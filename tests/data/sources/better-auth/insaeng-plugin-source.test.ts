import { randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthInstanceSource } from "../../../../src/data/sources/better-auth/better-auth-instance-source.js";
import { InsaengPluginSource } from "../../../../src/data/sources/better-auth/insaeng-plugin-source.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuth,
  pkceAuthorization,
} from "../../../support/better-auth-flow.js";

const { instance, users, registry, http } = await migratedBetterAuth();
const flow = new BetterAuthFlow(instance);
const { defaultSystemUserId, requestedClientId } =
  PostgresBetterAuthInstanceSource;
const context = await instance.auth.$context;

const jobsClient = {
  clientId: "jobs-web",
  redirectUri: "https://jobs.apps.example.test/callback",
  resource: "https://jobs.apps.example.test",
};

const nativeClient = {
  clientId: "native-cli",
  redirectUris: [
    "http://127.0.0.1/callback",
    "http://localhost:8765/callback?from=cli",
    "http://[::1]/callback",
  ],
};

async function signingKey(kid: string) {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
    crv: "Ed25519",
    extractable: true,
  });
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "EdDSA" };
  const clientAuth = async () => ({
    client_assertion_type:
      "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    client_assertion: await new SignJWT()
      .setProtectedHeader({ alg: "EdDSA", kid })
      .setIssuer(jobsClient.clientId)
      .setSubject(jobsClient.clientId)
      .setAudience(`${flowBaseUrl}/api/auth/oauth2/token`)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("60s")
      .sign(privateKey),
  });
  return { privateKey, jwk, clientAuth };
}

function postOverHttp(path: string, body: unknown): Promise<Response> {
  return http.handler(
    new Request(`${flowBaseUrl}/api/auth/insaeng/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: flowBaseUrl },
      body: JSON.stringify(body),
    }),
  );
}

async function authorize(
  changes: Record<string, string | null>,
): Promise<Response> {
  const { query } = pkceAuthorization(jobsClient);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) {
      query.delete(name);
    } else {
      query.set(name, value);
    }
  }
  return http.handler(
    new Request(
      `${flowBaseUrl}/api/auth/oauth2/authorize?${query.toString()}`,
      {
        headers: await flow.sessionHeaders(await flow.createUser()),
        redirect: "manual",
      },
    ),
  );
}

function redirectedTo(response: Response): URL {
  return new URL(response.headers.get("location") ?? "", flowBaseUrl);
}

const firstKey = await signingKey("jobs-web-1");
const secondKey = await signingKey("jobs-web-2");

beforeAll(async () => {
  const headers = await registry.systemSessionHeaders();
  await instance.auth.api.adminCreateOAuthResource({
    headers,
    body: { identifier: jobsClient.resource },
  });
  await requestedClientId.run(jobsClient.clientId, () =>
    instance.auth.api.adminCreateOAuthClient({
      headers,
      body: {
        token_endpoint_auth_method: "private_key_jwt",
        jwks: { keys: [firstKey.jwk] },
        redirect_uris: [jobsClient.redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        scope: "openid offline_access",
        skip_consent: true,
        resources: [jobsClient.resource],
      },
    }),
  );
  await requestedClientId.run(nativeClient.clientId, () =>
    instance.auth.api.adminCreateOAuthClient({
      headers,
      body: {
        application_type: "native",
        token_endpoint_auth_method: "none",
        redirect_uris: nativeClient.redirectUris,
        grant_types: ["authorization_code"],
      },
    }),
  );
});

describe("InsaengPluginSource", () => {
  it("creates a system user with no sign-in method", async () => {
    const user = await users.findUserById(defaultSystemUserId);
    const accounts =
      await context.internalAdapter.findAccounts(defaultSystemUserId);

    expect(user).toMatchObject({ role: "insaeng-system" });
    expect(accounts).toEqual([]);
  });

  it("creates a system session for the system user on each call", async () => {
    const first = await registry.systemSessionHeaders();
    const second = await registry.systemSessionHeaders();

    expect(second.get("cookie")).not.toBe(first.get("cookie"));
    await expect(
      instance.auth.api.getSession({ headers: first }),
    ).resolves.toMatchObject({
      user: { id: defaultSystemUserId },
    });
  });

  it("lets the system session manage OAuth resources and clients", async () => {
    const headers = await registry.systemSessionHeaders();

    const resource = await instance.auth.api.adminCreateOAuthResource({
      headers,
      body: { identifier: "https://notes.apps.example.test", name: "notes" },
    });
    const client = await requestedClientId.run("notes-web", () =>
      instance.auth.api.adminCreateOAuthClient({
        headers,
        body: { redirect_uris: ["https://notes.apps.example.test/callback"] },
      }),
    );

    expect(resource).toMatchObject({
      identifier: "https://notes.apps.example.test",
    });
    expect(client.client_id).toBe("notes-web");
  });

  it("replaces a client's keys in place and keeps its refresh token", async () => {
    const signedIn = await flow.signInWithPkce(
      await flow.createUser(),
      jobsClient,
      await firstKey.clientAuth(),
    );
    const refreshToken = signedIn.body.refresh_token ?? "";

    await registry.replaceClientJwks(jobsClient.clientId, {
      keys: [secondKey.jwk],
    });
    const withOldKey = await flow.refresh(
      refreshToken,
      jobsClient,
      await firstKey.clientAuth(),
    );
    const withNewKey = await flow.refresh(
      refreshToken,
      jobsClient,
      await secondKey.clientAuth(),
    );

    expect(signedIn.status).toBe(200);
    expect(withOldKey.status).toBe(401);
    expect(withNewKey.status).toBe(200);
    expect(withNewKey.body.refresh_token).toEqual(expect.any(String));
  });

  it("refuses keys that are not public", async () => {
    const privateJwk = {
      ...(await exportJWK(firstKey.privateKey)),
      alg: "EdDSA",
    };

    await expect(
      registry.replaceClientJwks(jobsClient.clientId, { keys: [privateJwk] }),
    ).rejects.toThrow("jwks must contain only public asymmetric keys");
  });

  it("refuses to replace the keys of an unknown client", async () => {
    await expect(
      registry.replaceClientJwks("unknown-client", { keys: [secondKey.jwk] }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("serves neither endpoint over HTTP", async () => {
    const systemSession = await postOverHttp("system-session", {});
    const replaceJwks = await postOverHttp("replace-client-jwks", {
      clientId: jobsClient.clientId,
      jwks: { keys: [firstKey.jwk] },
    });

    expect(systemSession.status).toBe(404);
    expect(replaceJwks.status).toBe(404);
  });
});

describe("InsaengPluginSource.unsupportedPrompts", () => {
  it.each(["login", "none", "consent", "login consent", ""])(
    "accepts prompt=%j",
    (prompt) => {
      expect(InsaengPluginSource.unsupportedPrompts(prompt)).toEqual([]);
    },
  );

  it.each([
    ["create", ["create"]],
    ["select_account", ["select_account"]],
    ["login  unknown", ["unknown"]],
  ])("refuses the unsupported values in prompt=%j", (prompt, refused) => {
    expect(InsaengPluginSource.unsupportedPrompts(prompt)).toEqual(refused);
  });
});

describe("InsaengPluginSource authorize prompts", () => {
  it.each([
    ["create", "create"],
    ["select_account", "select_account"],
    ["unknown", "unknown"],
    ["login create", "create"],
  ])(
    "refuses prompt=%s with invalid_request at the client's redirect URI",
    async (prompt, refused) => {
      const response = await authorize({ prompt });
      const location = redirectedTo(response);

      expect(response.status).toBe(302);
      expect(`${location.origin}${location.pathname}`).toBe(
        jobsClient.redirectUri,
      );
      expect(Object.fromEntries(location.searchParams)).toEqual({
        error: "invalid_request",
        error_description: `prompt ${refused} is not supported`,
        state: "state",
        iss: flowBaseUrl,
      });
    },
  );

  it.each([
    "http://127.0.0.1/callback",
    "http://127.0.0.1:54321/callback",
    "http://localhost:54321/callback?from=cli",
    "http://[::1]:54321/callback",
  ])(
    "refuses an unsupported prompt at the loopback redirect %s",
    async (redirectUri) => {
      const response = await authorize({
        client_id: nativeClient.clientId,
        redirect_uri: redirectUri,
        prompt: "create",
      });
      const location = redirectedTo(response);

      expect(response.status).toBe(302);
      expect(location.href.startsWith(redirectUri)).toBe(true);
      expect(location.searchParams.get("error")).toBe("invalid_request");
    },
  );

  it.each([
    { redirect_uri: "https://attacker.example.test/callback" },
    { redirect_uri: "https://jobs.apps.example.test:8443/callback" },
    { client_id: "unknown-client" },
    { redirect_uri: null },
    ...[
      "http://127.0.0.1:54321/elsewhere",
      "http://127.0.0.1:54321/callback?extra=1",
      "http://127.0.0.1:54321/callback#fragment",
      "https://127.0.0.1:54321/callback",
      "http://127.0.0.2:54321/callback",
      "http://127.0.0.1:99999/callback",
      "http://127.0.0.1:54321@attacker.example.test/callback",
      "http://127.0.0.1.attacker.example.test/callback",
    ].map((redirect_uri) => ({
      client_id: nativeClient.clientId,
      redirect_uri,
    })),
  ])(
    "refuses an unsupported prompt without redirecting for %o",
    async (changes) => {
      const response = await authorize({ ...changes, prompt: "create" });

      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      await expect(response.json()).resolves.toMatchObject({
        error: "invalid_request",
      });
    },
  );

  it.each([null, "none"])(
    "issues a code for prompt=%s to a signed-in user",
    async (prompt) => {
      const location = redirectedTo(await authorize({ prompt }));

      expect(`${location.origin}${location.pathname}`).toBe(
        jobsClient.redirectUri,
      );
      expect(location.searchParams.get("code")).toEqual(expect.any(String));
    },
  );

  it("sends prompt=login to the login page", async () => {
    const location = redirectedTo(await authorize({ prompt: "login" }));

    expect(location.pathname).toBe("/login");
  });

  it("sends prompt=consent to the consent-required refusal", async () => {
    const location = redirectedTo(await authorize({ prompt: "consent" }));

    expect(location.pathname).toBe(
      `/api/auth${InsaengPluginSource.consentRequiredPath}`,
    );
  });
});
