import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import {
  createLocalJWKSet,
  decodeJwt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  jwtVerify,
  type JSONWebKeySet,
  SignJWT,
} from "jose";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { AuthEndpointsRoute } from "../../../../src/app/http/auth-endpoints/auth-endpoints-route.js";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";
import { BetterAuthEndpointsRepo } from "../../../../src/data/auth-endpoints/auth-endpoints-repo.js";
import { PostgresGrantsRepo } from "../../../../src/data/grants/grants-repo.js";
import { ProviderRegistryStoreRepo } from "../../../../src/data/registry/registry-store-repo.js";
import { PostgresDbSource } from "../../../../src/data/sources/db/db-source.js";
import { BetterAuthUsersRepo } from "../../../../src/data/users/users-repo.js";
import { PostgresBetterAuthInstanceSource } from "../../../../src/data/sources/better-auth/better-auth-instance-source.js";
import { ForwardAuthEndpointUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import { ListAuthEndpointsUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/list-auth-endpoints-use-case.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuth,
  migratedPool,
  pkceAuthorization,
} from "../../../support/better-auth-flow.js";
import {
  aClient,
  anApp,
  aServiceClient,
} from "../../../support/registry/fake-repos.js";

const pool = await migratedPool();
const {
  instance,
  signIn,
  users,
  registry: registrySource,
  http,
} = await migratedBetterAuth(pool);
const flow = new BetterAuthFlow(instance);
const tokenEndpoint = `${flowBaseUrl}/api/auth/oauth2/token`;
const cli = {
  clientId: "insaeng-cli",
  redirectUri: "http://127.0.0.1:8765/callback",
  resource: "https://notes.apps.example.test",
};
const service = { clientId: "notes-service", kid: "notes-1" };
const deviceClientId = "insaeng-device";
const deviceCodeGrant = "urn:ietf:params:oauth:grant-type:device_code";
const { privateKey, publicKey } = await generateKeyPair("EdDSA", {
  crv: "Ed25519",
  extractable: true,
});

class SignedInAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware((_c, next) => next());
  }
}

const authEndpointsRepo = new BetterAuthEndpointsRepo(http);
const app = new HonoHttpServer({
  logger: pino({ level: "silent" }),
  authentication: new SignedInAuthentication(),
  publicRoutes: [
    new AuthEndpointsRoute(
      new ListAuthEndpointsUseCaseImpl(authEndpointsRepo),
      new ForwardAuthEndpointUseCaseImpl(authEndpointsRepo),
    ),
  ],
}).app;

async function post(
  path: string,
  form: Record<string, string>,
): Promise<Response> {
  return app.request(`${flowBaseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
}

async function registerDeviceClient(): Promise<void> {
  const headers = await flow.sessionHeaders(
    PostgresBetterAuthInstanceSource.defaultSystemUserId,
  );
  await PostgresBetterAuthInstanceSource.requestedClientId.run(
    deviceClientId,
    () =>
      instance.auth.api.adminCreateOAuthClient({
        headers,
        body: {
          application_type: "native",
          token_endpoint_auth_method: "none",
          grant_types: [deviceCodeGrant, "refresh_token"],
          scope: "openid offline_access",
          skip_consent: true,
          resources: [cli.resource],
        },
      }),
  );
}

async function deviceCodeMintedByTheProvider(): Promise<
  Record<string, string>
> {
  const response = await http.handler(
    new Request(`${flowBaseUrl}/api/auth/device/code`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: flowBaseUrl,
      },
      body: new URLSearchParams({
        client_id: deviceClientId,
        scope: "openid offline_access",
        resource: cli.resource,
      }),
    }),
  );
  return (await response.json()) as Record<string, string>;
}

async function decideDevice(
  decision: "approve" | "deny",
  userCode: string,
): Promise<{ claimed: Response; decided: Response }> {
  const headers = await flow.sessionHeaders(await flow.createUser());
  const query = new URLSearchParams({ user_code: userCode });
  const claimed = await app.request(
    `${flowBaseUrl}/api/auth/device?${query.toString()}`,
    { headers },
  );
  headers.set("content-type", "application/json");
  const decided = await app.request(
    `${flowBaseUrl}/api/auth/device/${decision}`,
    { method: "POST", headers, body: JSON.stringify({ userCode }) },
  );
  return { claimed, decided };
}

function pollDeviceToken(deviceCode: string): Promise<Response> {
  return post("/api/auth/oauth2/token", {
    grant_type: deviceCodeGrant,
    device_code: deviceCode,
    client_id: deviceClientId,
    resource: cli.resource,
  });
}

function clientAssertion(): Promise<string> {
  return new SignJWT()
    .setProtectedHeader({ alg: "EdDSA", kid: service.kid })
    .setIssuer(service.clientId)
    .setSubject(service.clientId)
    .setAudience(tokenEndpoint)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(privateKey);
}

async function signedInRefreshToken(): Promise<string> {
  const signedIn = await flow.signInWithPkce(await flow.createUser(), cli);
  return signedIn.body.refresh_token ?? "";
}

async function signedInBrowser(userId: string): Promise<Headers> {
  const headers = await flow.sessionHeaders(userId);
  headers.set("origin", "https://notes.apps.example.test");
  return headers;
}

async function getWith(
  path: string,
  headers: Headers = new Headers(),
): Promise<Response> {
  return app.request(`${flowBaseUrl}${path}`, { headers });
}

async function startGoogleSignIn() {
  const started = await signIn.signInSocial({
    provider: "google",
    callbackURL: "https://notes.apps.example.test/",
    errorCallbackURL: "https://notes.apps.example.test/",
  });
  const googleUrl = new URL(started?.url ?? "");
  return {
    googleUrl,
    state: googleUrl.searchParams.get("state") ?? "",
    setCookies: started?.setCookies ?? [],
  };
}

function refresh(refreshToken: string): Promise<Response> {
  return post("/api/auth/oauth2/token", {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: cli.clientId,
    resource: cli.resource,
  });
}

beforeAll(async () => {
  await flow.registerPublicClient(cli, "insaeng CLI");
  await registerDeviceClient();
});

describe("AuthEndpointsRoute", () => {
  it("rotates a refresh token", async () => {
    const refreshToken = await signedInRefreshToken();

    const response = await refresh(refreshToken);
    const tokens = (await response.json()) as Record<string, string>;

    expect(response.status).toBe(200);
    expect(tokens.refresh_token).toEqual(expect.any(String));
    expect(tokens.refresh_token).not.toBe(refreshToken);
  });

  it("revokes a refresh token, then passes the RFC 6749 refresh error through uncached", async () => {
    const refreshToken = await signedInRefreshToken();

    const revoked = await post("/api/auth/oauth2/revoke", {
      token: refreshToken,
      token_type_hint: "refresh_token",
      client_id: cli.clientId,
    });
    const refreshed = await refresh(refreshToken);

    expect(revoked.status).toBe(200);
    expect(refreshed.status).toBe(400);
    expect(refreshed.headers.get("cache-control")).toBe("no-store");
    await expect(refreshed.json()).resolves.toMatchObject({
      error: "invalid_grant",
    });
  });

  it.each(["GET", "POST"])(
    "answers %s userinfo for a bearer token",
    async (method) => {
      const userId = await flow.createUser();
      const signedIn = await flow.signInWithPkce(userId, cli);

      const response = await app.request(
        `${flowBaseUrl}/api/auth/oauth2/userinfo`,
        {
          method,
          headers: {
            authorization: `Bearer ${signedIn.body.access_token ?? ""}`,
          },
        },
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ sub: userId });
    },
  );

  it("refuses to start the device flow", async () => {
    const response = await post("/api/auth/device/code", {
      client_id: deviceClientId,
      scope: "openid offline_access",
      resource: cli.resource,
    });

    expect(response.status).toBe(404);
  });

  it.each(["approve", "deny"] as const)(
    "refuses to %s a device, so its device code never issues tokens",
    async (decision) => {
      const deviceCode = await deviceCodeMintedByTheProvider();

      const { claimed, decided } = await decideDevice(
        decision,
        deviceCode.user_code ?? "",
      );
      const response = await pollDeviceToken(deviceCode.device_code ?? "");

      expect(claimed.status).toBe(404);
      expect(decided.status).toBe(404);
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        error: "authorization_pending",
      });
    },
  );

  it("redirects an authorize request without a session to /login with the provider's signed query", async () => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: cli.clientId,
      redirect_uri: cli.redirectUri,
      scope: "openid offline_access",
      state: "state",
      code_challenge: "challenge-challenge-challenge-challenge-0123",
      code_challenge_method: "S256",
      resource: cli.resource,
    });

    const response = await app.request(
      `${flowBaseUrl}/api/auth/oauth2/authorize?${query.toString()}`,
    );
    const location = new URL(
      response.headers.get("location") ?? "",
      flowBaseUrl,
    );

    expect(response.status).toBe(302);
    expect(location.pathname).toBe("/login");
    expect(Object.fromEntries(location.searchParams)).toMatchObject({
      ...Object.fromEntries(query),
      exp: expect.any(String) as unknown,
      sig: expect.any(String) as unknown,
    });
  });

  it("starts Google sign-in and returns a declined one to the app with its error", async () => {
    const { googleUrl, state, setCookies } = await startGoogleSignIn();

    const response = await getWith(
      `/api/auth/callback/google?state=${state}&error=access_denied`,
      new Headers({ cookie: setCookies[0]?.split(";")[0] ?? "" }),
    );

    expect(googleUrl.origin).toBe("https://accounts.google.com");
    expect(googleUrl.searchParams.get("redirect_uri")).toBe(
      `${flowBaseUrl}/api/auth/callback/google`,
    );
    expect(setCookies).toEqual([
      expect.stringMatching(
        /^__Secure-better-auth\.state=.+; Max-Age=300; Domain=apps\.example\.test; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
      ),
    ]);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://notes.apps.example.test/?error=access_denied",
    );
    expect(response.headers.getSetCookie()).toEqual([
      "__Secure-better-auth.state=; Max-Age=0; Domain=apps.example.test; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
  });

  it("refuses a Google callback whose state cookie is missing", async () => {
    const { state } = await startGoogleSignIn();

    const response = await getWith(
      `/api/auth/callback/google?state=${state}&code=code-1`,
    );
    const location = new URL(response.headers.get("location") ?? "");

    expect(response.status).toBe(302);
    expect(location.searchParams.get("error")).toBe("state_mismatch");
  });

  it("signs out a session from an app under the cookie domain and expires its cookie", async () => {
    const headers = await signedInBrowser(await flow.createUser());

    const response = await app.request(`${flowBaseUrl}/api/auth/sign-out`, {
      method: "POST",
      headers,
    });
    const session = await getWith("/api/auth/get-session", headers);

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual(
      expect.arrayContaining([
        "__Secure-better-auth.session_token=; Max-Age=0; Domain=apps.example.test; Path=/; HttpOnly; Secure; SameSite=Lax",
      ]),
    );
    await expect(session.json()).resolves.toBeNull();
  });

  it.each([
    "http://notes.apps.example.test",
    "https://notesapps.example.test",
    "https://notes.apps.example.test:8443",
    "https://evil.example.test",
  ])("refuses a sign-out from %s and keeps the session", async (origin) => {
    const headers = await signedInBrowser(await flow.createUser());
    headers.set("origin", origin);

    const response = await app.request(`${flowBaseUrl}/api/auth/sign-out`, {
      method: "POST",
      headers,
    });
    const session = await getWith("/api/auth/get-session", headers);

    expect(response.status).toBe(403);
    await expect(session.json()).resolves.not.toBeNull();
  });

  it("issues a session JWT that verifies against the served JWKS", async () => {
    const userId = await flow.createUser();

    const token = await getWith(
      "/api/auth/token",
      await signedInBrowser(userId),
    );
    const jwks = await getWith("/api/auth/jwks");
    const { token: jwt } = (await token.json()) as { token: string };
    const keySet = (await jwks.json()) as JSONWebKeySet;
    const { payload } = await jwtVerify(jwt, createLocalJWKSet(keySet));

    expect(token.status).toBe(200);
    expect(keySet.keys).toEqual([
      expect.objectContaining({ kty: "OKP", crv: "Ed25519" }),
    ]);
    expect(payload.sub).toBe(userId);
  });

  it("gives a banned user no session, no token, no refresh and no new session", async () => {
    const userId = await flow.createUser();
    const headers = await signedInBrowser(userId);
    const signedIn = await flow.signInWithPkce(userId, cli);

    await new BetterAuthUsersRepo(users).setBanned(userId, true);
    const session = await getWith("/api/auth/get-session", headers);
    const token = await getWith("/api/auth/token", headers);
    const refreshed = await refresh(signedIn.body.refresh_token ?? "");

    await expect(session.json()).resolves.toBeNull();
    expect(token.status).toBe(401);
    expect(refreshed.status).toBe(400);
    await expect(refreshed.json()).resolves.toMatchObject({
      error: "invalid_grant",
    });
    await expect(flow.sessionHeaders(userId)).rejects.toMatchObject({
      body: { code: "BANNED_USER" },
    });
  });

  it.each([
    ["POST", "/api/auth/oauth2/register"],
    ["POST", "/api/auth/oauth2/introspect"],
    ["GET", "/api/auth/oauth2/token"],
  ])(
    "answers an unlisted %s %s with 404 for a signed-in caller",
    async (method, path) => {
      const response = await app.request(`${flowBaseUrl}${path}`, { method });

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toBe(
        "application/problem+json",
      );
    },
  );
});

describe("AuthEndpointsRoute access-token roles", () => {
  const db = new PostgresDbSource({ pool });
  const portlessLoopbackRedirect = "http://127.0.0.1/callback";
  const notes = anApp({
    identity: cli.resource,
    roles: [
      { name: "reader", description: "Reads notes" },
      { name: "writer", description: "Writes notes" },
    ],
  });
  const photos = anApp({
    identity: "https://photos.apps.example.test",
    name: "photos",
    roles: [{ name: "viewer", description: "Views photos" }],
  });

  async function authorizeAndRedeem(
    userId: string,
    client: typeof cli,
  ): Promise<{ location: URL; token: Response }> {
    const { query, verifier } = pkceAuthorization(client);
    const authorize = await getWith(
      `/api/auth/oauth2/authorize?${query.toString()}`,
      await flow.sessionHeaders(userId),
    );
    const location = new URL(
      authorize.headers.get("location") ?? "",
      flowBaseUrl,
    );
    const token = await post("/api/auth/oauth2/token", {
      grant_type: "authorization_code",
      code: location.searchParams.get("code") ?? "",
      redirect_uri: client.redirectUri,
      client_id: client.clientId,
      code_verifier: verifier,
      resource: client.resource,
    });
    return { location, token };
  }

  async function userTokenOn(userId: string, resource: string) {
    const { token } = await authorizeAndRedeem(userId, { ...cli, resource });
    const tokens = (await token.json()) as Record<string, string>;
    return decodeJwt(tokens.access_token ?? "");
  }

  beforeAll(async () => {
    const registry = new ProviderRegistryStoreRepo(registrySource, db);
    const jwk = { ...(await exportJWK(publicKey)), kid: service.kid };
    await registry.upsertApp(notes);
    await registry.upsertApp(photos);
    await registry.upsertClient(
      aClient({
        id: cli.clientId,
        redirectUris: [portlessLoopbackRedirect],
        grantTypes: ["authorization_code", "refresh_token"],
        apps: [notes.identity, photos.identity],
      }),
    );
    await registry.upsertClient(
      aServiceClient({
        id: service.clientId,
        jwks: [{ ...jwk, kty: "OKP", alg: "EdDSA", use: "sig" }],
        grants: [{ app: notes.identity, roles: ["reader", "admin"] }],
      }),
    );
  });

  it("gives a user's tokens for two apps each app's roles", async () => {
    const userId = await flow.createUser();
    const grants = new PostgresGrantsRepo(db);
    await grants.add({ userId, app: notes.identity, role: "writer" });
    await grants.add({ userId, app: photos.identity, role: "viewer" });

    const onNotes = await userTokenOn(userId, notes.identity);
    const onPhotos = await userTokenOn(userId, photos.identity);

    expect(onNotes.aud).toContain(notes.identity);
    expect(onNotes).toMatchObject({
      roles: ["writer"],
      email: `${userId}@example.test`,
      name: userId,
    });
    expect(onPhotos.aud).toContain(photos.identity);
    expect(onPhotos.roles).toEqual(["viewer"]);
  });

  it("redeems a code for the CLI on any port of its portless loopback redirect", async () => {
    const client = { ...cli, redirectUri: "http://127.0.0.1:54321/callback" };

    const { location, token } = await authorizeAndRedeem(
      await flow.createUser(),
      client,
    );

    expect(`${location.origin}${location.pathname}`).toBe(client.redirectUri);
    expect(location.searchParams.get("code")).toEqual(expect.any(String));
    expect(token.status).toBe(200);
  });

  it("refuses a loopback redirect whose path differs from the registered one", async () => {
    const { location } = await authorizeAndRedeem(await flow.createUser(), {
      ...cli,
      redirectUri: "http://127.0.0.1:54321/elsewhere",
    });

    expect(location.origin).toBe(flowBaseUrl);
    expect(location.searchParams.get("error")).toBe("invalid_redirect");
  });

  it("gives a client-credentials token the client's granted roles", async () => {
    const response = await post("/api/auth/oauth2/token", {
      grant_type: "client_credentials",
      client_id: service.clientId,
      client_assertion_type:
        "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: await clientAssertion(),
      resource: notes.identity,
    });
    const tokens = (await response.json()) as Record<string, string>;
    const claims = decodeJwt(tokens.access_token ?? "");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(decodeProtectedHeader(tokens.access_token ?? "").typ).toBe("at+jwt");
    expect(claims).toMatchObject({
      client_id: service.clientId,
      aud: notes.identity,
      scope: "service",
      roles: ["reader"],
    });
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(300);
  });
});
