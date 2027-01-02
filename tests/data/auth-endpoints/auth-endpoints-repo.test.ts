import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { BetterAuthEndpointsRepo } from "../../../src/data/auth-endpoints/auth-endpoints-repo.js";
import type { DiscoveryMetadata } from "../../../src/domain/auth-endpoints/auth-endpoint-entity.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuth,
} from "../../support/better-auth-flow.js";

const { instance, http } = await migratedBetterAuth();
const repo = new BetterAuthEndpointsRepo(http);
const flow = new BetterAuthFlow(instance);
const client = {
  clientId: "notes-web",
  redirectUri: "http://127.0.0.1:8765/callback",
  resource: "https://notes.apps.example.test",
};

function revoke(form: Record<string, string>): Promise<Response> {
  return repo.forward(
    new Request(`${flowBaseUrl}/api/auth/oauth2/revoke`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form),
    }),
  );
}

async function signedInRefreshToken(): Promise<string> {
  const signedIn = await flow.signInWithPkce(await flow.createUser(), client);
  return signedIn.body.refresh_token ?? "";
}

const dayMs = 24 * 60 * 60 * 1000;

interface ForwardedSession {
  session: Record<string, unknown>;
  user: Record<string, unknown>;
}

function getSession(headers: Headers = new Headers()): Promise<Response> {
  return repo.forward(
    new Request(`${flowBaseUrl}/api/auth/get-session`, { headers }),
  );
}

async function signedInHeaders(): Promise<{
  userId: string;
  headers: Headers;
}> {
  const userId = await flow.createUser(randomUUID());
  return { userId, headers: await flow.sessionHeaders(userId) };
}

async function ageSessionsOf(userId: string): Promise<void> {
  const { adapter } = await instance.auth.$context;
  await adapter.updateMany({
    model: "session",
    where: [{ field: "userId", value: userId }],
    update: { expiresAt: new Date(Date.now() + 5 * dayMs) },
  });
}

beforeAll(async () => {
  await flow.registerPublicClient(client, "Notes web");
});

describe("BetterAuthEndpointsRepo endpoints", () => {
  it("lists the better-auth endpoints the service serves", () => {
    expect(repo.endpoints()).toEqual(
      expect.arrayContaining([
        { method: "POST", path: "/api/auth/oauth2/token" },
        { method: "GET", path: "/api/auth/oauth2/authorize" },
        { method: "GET", path: "/api/auth/get-session" },
      ]),
    );
  });

  it("leaves out the device flow and the provider's admin endpoints", () => {
    const paths = repo.endpoints().map(({ path }) => path);

    expect(paths).not.toContain("/api/auth/device/code");
    expect(paths).not.toContain("/api/auth/oauth2/register");
    expect(paths).not.toContain("/api/auth/oauth2/introspect");
  });
});

describe("BetterAuthEndpointsRepo discovery metadata", () => {
  it.each(["oauth-authorization-server", "openid-configuration"] as const)(
    "reads the provider's %s metadata",
    async (document) => {
      const metadata = await repo.discoveryMetadata(
        document,
        new Request(`${flowBaseUrl}/.well-known/${document}`),
      );

      expect(metadata).toMatchObject({
        issuer: flowBaseUrl,
        authorization_endpoint: `${flowBaseUrl}/api/auth/oauth2/authorize`,
        token_endpoint: `${flowBaseUrl}/api/auth/oauth2/token`,
        jwks_uri: `${flowBaseUrl}/api/auth/jwks`,
        grant_types_supported: [
          "authorization_code",
          "refresh_token",
          "client_credentials",
        ],
      });
    },
  );

  it("leaves out the provider's endpoints the allowlist does not serve", async () => {
    const metadata = await repo.discoveryMetadata(
      "openid-configuration",
      new Request(`${flowBaseUrl}/.well-known/openid-configuration`),
    );

    expect(metadata).not.toHaveProperty("introspection_endpoint");
    expect(metadata).toMatchObject({
      prompt_values_supported: ["login", "none"],
    });
  });
});

describe("BetterAuthEndpointsRepo served discovery metadata", () => {
  const baseUrl = "https://auth.apps.example.test";
  const deviceCodeGrant = "urn:ietf:params:oauth:grant-type:device_code";

  function discoveryMetadataServedFrom(
    metadata: DiscoveryMetadata,
  ): Promise<DiscoveryMetadata> {
    const answer = () => Promise.resolve(Response.json(metadata));
    return new BetterAuthEndpointsRepo({
      handler: answer,
      authServerMetadata: answer,
      openIdConfiguration: answer,
    }).discoveryMetadata(
      "openid-configuration",
      new Request(`${baseUrl}/.well-known/openid-configuration`),
    );
  }

  it("advertises only the endpoints the allowlist serves", async () => {
    const metadata = await discoveryMetadataServedFrom({
      issuer: baseUrl,
      token_endpoint: `${baseUrl}/api/auth/oauth2/token`,
      device_authorization_endpoint: `${baseUrl}/api/auth/device/code`,
      introspection_endpoint: `${baseUrl}/api/auth/oauth2/introspect`,
      end_session_endpoint: `${baseUrl}/api/auth/oauth2/end-session`,
      registration_endpoint: "not a url",
      scopes_supported: ["openid"],
    });

    expect(metadata).toEqual({
      issuer: baseUrl,
      token_endpoint: `${baseUrl}/api/auth/oauth2/token`,
      scopes_supported: ["openid"],
    });
  });

  it("advertises only the prompts and client authentication the service supports", async () => {
    const metadata = await discoveryMetadataServedFrom({
      issuer: baseUrl,
      token_endpoint: `${baseUrl}/api/auth/oauth2/token`,
      revocation_endpoint: `${baseUrl}/api/auth/oauth2/revoke`,
      prompt_values_supported: [
        "login",
        "consent",
        "create",
        "select_account",
        "none",
      ],
      token_endpoint_auth_methods_supported: [
        "client_secret_basic",
        "client_secret_post",
        "private_key_jwt",
      ],
      revocation_endpoint_auth_methods_supported: [
        "client_secret_basic",
        "private_key_jwt",
      ],
    });

    expect(metadata).toEqual({
      issuer: baseUrl,
      token_endpoint: `${baseUrl}/api/auth/oauth2/token`,
      revocation_endpoint: `${baseUrl}/api/auth/oauth2/revoke`,
      prompt_values_supported: ["login", "none"],
      token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
      revocation_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
    });
  });

  it.each([
    {
      served: "withholds",
      deviceAuthorizationPath: "/api/auth/unserved-device-authorization",
      grantTypes: ["authorization_code"],
    },
    {
      served: "serves",
      deviceAuthorizationPath: "/api/auth/oauth2/token",
      grantTypes: ["authorization_code", deviceCodeGrant],
    },
  ])(
    "advertises $grantTypes when the allowlist $served the device authorization endpoint",
    async ({ deviceAuthorizationPath, grantTypes }) => {
      const metadata = await discoveryMetadataServedFrom({
        issuer: baseUrl,
        device_authorization_endpoint: `${baseUrl}${deviceAuthorizationPath}`,
        grant_types_supported: ["authorization_code", deviceCodeGrant],
      });

      expect(metadata).toMatchObject({ grant_types_supported: grantTypes });
    },
  );

  it("drops client authentication metadata of endpoints it does not serve", async () => {
    const metadata = await discoveryMetadataServedFrom({
      issuer: baseUrl,
      introspection_endpoint: `${baseUrl}/api/auth/oauth2/introspect`,
      introspection_endpoint_auth_methods_supported: ["private_key_jwt"],
      introspection_endpoint_auth_signing_alg_values_supported: ["EdDSA"],
    });

    expect(metadata).toEqual({ issuer: baseUrl });
  });

  it("drops back-channel logout and DPoP, which the service does not offer", async () => {
    const metadata = await discoveryMetadataServedFrom({
      issuer: baseUrl,
      backchannel_logout_supported: true,
      backchannel_logout_session_supported: true,
      dpop_signing_alg_values_supported: ["EdDSA", "ES256"],
    });

    expect(metadata).toEqual({ issuer: baseUrl });
  });

  it("drops a jwks_uri the allowlist does not serve", async () => {
    const metadata = await discoveryMetadataServedFrom({
      issuer: baseUrl,
      jwks_uri: `${baseUrl}/api/auth/unserved-jwks`,
    });

    expect(metadata).toEqual({ issuer: baseUrl });
  });
});

describe("BetterAuthEndpointsRepo forwarding", () => {
  it("forwards an endpoint it does not normalize unchanged", async () => {
    const response = await repo.forward(
      new Request(`${flowBaseUrl}/api/auth/ok`),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});

describe("BetterAuthEndpointsRepo revocation", () => {
  it.each([
    {},
    { token_type_hint: "access_token" },
    { token_type_hint: "refresh_token" },
  ])("answers 200 for an unknown token with hint %o", async (hint) => {
    const response = await revoke({
      token: "garbage",
      client_id: client.clientId,
      ...hint,
    });

    expect(response.status).toBe(200);
  });

  it("answers 200 for an already revoked refresh token", async () => {
    const refreshToken = await signedInRefreshToken();
    const form = { token: refreshToken, client_id: client.clientId };

    const first = await revoke(form);
    const second = await revoke(form);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
  });

  it("rejects an unknown client", async () => {
    const response = await revoke({ token: "garbage", client_id: "unknown" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_client",
    });
  });

  it("rejects a request without a token", async () => {
    const response = await revoke({ client_id: client.clientId });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_request",
    });
  });
});

describe("BetterAuthEndpointsRepo get-session forwarding", () => {
  it("answers with the session and user but without the session token", async () => {
    const { userId, headers } = await signedInHeaders();

    const response = await getSession(headers);
    const body = (await response.json()) as ForwardedSession;

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/application\/json/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-auth-jwt")).toBeNull();
    expect(body.session).not.toHaveProperty("token");
    expect(body.session).toMatchObject({
      id: expect.any(String) as unknown,
      userId,
      expiresAt: expect.any(String) as unknown,
    });
    expect(body.user).toMatchObject({ id: userId });
  });

  it("passes on the refreshed session cookie without the session token", async () => {
    const { userId, headers } = await signedInHeaders();
    await ageSessionsOf(userId);

    const response = await getSession(headers);
    const body = (await response.json()) as ForwardedSession;

    expect(response.headers.getSetCookie()).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^__Secure-better-auth\.session_token=[^;]+;/),
      ]),
    );
    expect(body.session).not.toHaveProperty("token");
    expect(body.user).toMatchObject({ id: userId });
  });

  it("answers null without a session cookie", async () => {
    const response = await getSession();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toBeNull();
  });
});
