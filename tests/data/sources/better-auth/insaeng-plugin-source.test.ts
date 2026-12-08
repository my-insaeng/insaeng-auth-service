import { randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuthSource,
} from "../../../support/better-auth-flow.js";

const source = await migratedBetterAuthSource();
const flow = new BetterAuthFlow(source);
const { defaultSystemUserId, requestedClientId } = PostgresBetterAuthSource;
const context = await source.auth.$context;

const jobsClient = {
  clientId: "jobs-web",
  redirectUri: "https://jobs.apps.example.test/callback",
  resource: "https://jobs.apps.example.test",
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
  return source.handler(
    new Request(`${flowBaseUrl}/api/auth/insaeng/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: flowBaseUrl },
      body: JSON.stringify(body),
    }),
  );
}

const firstKey = await signingKey("jobs-web-1");
const secondKey = await signingKey("jobs-web-2");

beforeAll(async () => {
  const headers = await source.systemSessionHeaders();
  await source.auth.api.adminCreateOAuthResource({
    headers,
    body: { identifier: jobsClient.resource },
  });
  await requestedClientId.run(jobsClient.clientId, () =>
    source.auth.api.adminCreateOAuthClient({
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
});

describe("InsaengPluginSource", () => {
  it("creates a system user with no sign-in method", async () => {
    const user = await source.findUserById(defaultSystemUserId);
    const accounts =
      await context.internalAdapter.findAccounts(defaultSystemUserId);

    expect(user).toMatchObject({ role: "insaeng-system" });
    expect(accounts).toEqual([]);
  });

  it("reuses the system session until it nears expiry", async () => {
    const first = await source.systemSessionHeaders();
    const second = await source.systemSessionHeaders();

    expect(second.get("cookie")).toBe(first.get("cookie"));
    await expect(source.getSession(first)).resolves.toMatchObject({
      user: { id: defaultSystemUserId },
    });
  });

  it("lets the system session manage OAuth resources and clients", async () => {
    const headers = await source.systemSessionHeaders();

    const resource = await source.auth.api.adminCreateOAuthResource({
      headers,
      body: { identifier: "https://notes.apps.example.test", name: "notes" },
    });
    const client = await requestedClientId.run("notes-web", () =>
      source.auth.api.adminCreateOAuthClient({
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

    await source.replaceClientJwks(jobsClient.clientId, {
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
      source.replaceClientJwks(jobsClient.clientId, { keys: [privateJwk] }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("refuses to replace the keys of an unknown client", async () => {
    await expect(
      source.replaceClientJwks("unknown-client", { keys: [secondKey.jwk] }),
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
