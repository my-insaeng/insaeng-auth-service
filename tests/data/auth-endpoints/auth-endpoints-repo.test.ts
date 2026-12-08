import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { BetterAuthEndpointsRepo } from "../../../src/data/auth-endpoints/auth-endpoints-repo.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuthSource,
} from "../../support/better-auth-flow.js";

const source = await migratedBetterAuthSource();
const repo = new BetterAuthEndpointsRepo(source);
const flow = new BetterAuthFlow(source);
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
  const { adapter } = await source.auth.$context;
  await adapter.updateMany({
    model: "session",
    where: [{ field: "userId", value: userId }],
    update: { expiresAt: new Date(Date.now() + 5 * dayMs) },
  });
}

beforeAll(async () => {
  await flow.registerPublicClient(client, "Notes web");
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
      });
    },
  );
});

describe("BetterAuthEndpointsRepo forwarding", () => {
  it("forwards an endpoint without middleware unchanged", async () => {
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
