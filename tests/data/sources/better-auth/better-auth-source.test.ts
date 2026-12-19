import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import {
  decodeJwt,
  decodeProtectedHeader,
  errors,
  exportJWK,
  generateKeyPair,
  jwtVerify,
  SignJWT,
} from "jose";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import { PostgresPrincipalRolesSource } from "../../../../src/data/sources/db/principal-roles-source.js";
import { PostgresDbSource } from "../../../../src/data/sources/db/db-source.js";
import { NodePgMigrationSource } from "../../../../src/data/sources/db/migration-source.js";
import { pkceAuthorization } from "../../../support/better-auth-flow.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const migrationsDir = fileURLToPath(
  new URL("../../../../migrations", import.meta.url),
);
const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

async function migratedDatabase(): Promise<string> {
  const databaseUrl = await freshDatabase();
  await new NodePgMigrationSource({
    databaseUrl,
    dir: migrationsDir,
    logger: silentLogger,
  }).run();
  return databaseUrl;
}

const migratedDatabaseUrl = await migratedDatabase();
const rotatingDatabaseUrl = await migratedDatabase();
const emptyDatabaseUrl = await freshDatabase();

const baseUrl = "https://auth.apps.example.test";

const migratedPool = new pg.Pool({ connectionString: migratedDatabaseUrl });
const rotatingPool = new pg.Pool({ connectionString: rotatingDatabaseUrl });
const emptyPool = new pg.Pool({ connectionString: emptyDatabaseUrl });
afterAll(() =>
  Promise.all([migratedPool.end(), rotatingPool.end(), emptyPool.end()]),
);

const options = {
  baseUrl,
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
};

const source = new PostgresBetterAuthSource({
  ...options,
  pool: migratedPool,
  principalRoles: new PostgresPrincipalRolesSource(
    new PostgresDbSource({ pool: migratedPool }),
  ),
});
const { defaultSystemUserId, requestedClientId } = PostgresBetterAuthSource;
const context = await source.auth.$context;
const tokenEndpoint = `${baseUrl}/api/auth/oauth2/token`;
const notesResource = "https://notes.apps.example.test";
const cliRedirectUri = "http://127.0.0.1:8765/callback";
const cliClientId = "insaeng-cli";
const deviceCodeGrant = "urn:ietf:params:oauth:grant-type:device_code";

async function sessionHeaders(userId: string): Promise<Headers> {
  const session = await context.internalAdapter.createSession(userId);
  const signature = await makeSignature(session.token, context.secret);
  const value = encodeURIComponent(`${session.token}.${signature}`);
  return new Headers({
    cookie: `${context.authCookies.sessionToken.name}=${value}`,
    origin: baseUrl,
  });
}

async function createUser(id: string): Promise<void> {
  await context.adapter.create({
    model: "user",
    data: {
      id,
      email: `${id}@example.test`,
      name: id,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    forceAllowId: true,
  });
}

function requestToken(form: Record<string, string>): Promise<Response> {
  return source.handler(
    new Request(tokenEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: baseUrl,
      },
      body: new URLSearchParams(form),
    }),
  );
}

async function createDeviceClient(): Promise<string> {
  const client = await source.auth.api.adminCreateOAuthClient({
    headers: systemHeaders,
    body: {
      application_type: "native",
      token_endpoint_auth_method: "none",
      grant_types: [deviceCodeGrant, "refresh_token"],
      scope: "openid offline_access",
      skip_consent: true,
      resources: [notesResource],
    },
  });
  return client.client_id;
}

async function requestDeviceCode(
  clientId: string,
): Promise<Record<string, string>> {
  const response = await source.handler(
    new Request(`${baseUrl}/api/auth/device/code`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: baseUrl,
      },
      body: new URLSearchParams({
        client_id: clientId,
        scope: "openid offline_access",
        resource: notesResource,
      }),
    }),
  );
  return (await response.json()) as Record<string, string>;
}

async function approveDevice(userCode: string, userId: string) {
  const headers = await sessionHeaders(userId);
  await source.handler(
    new Request(
      `${baseUrl}/api/auth/device?${new URLSearchParams({ user_code: userCode }).toString()}`,
      { headers },
    ),
  );
  headers.set("content-type", "application/json");
  return source.handler(
    new Request(`${baseUrl}/api/auth/device/approve`, {
      method: "POST",
      headers,
      body: JSON.stringify({ userCode }),
    }),
  );
}

function pollDeviceToken(
  clientId: string,
  deviceCode: string,
): Promise<Response> {
  return requestToken({
    grant_type: deviceCodeGrant,
    device_code: deviceCode,
    client_id: clientId,
    resource: notesResource,
  });
}

function pkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

async function signInThroughCli(userId: string) {
  const browserHeaders = await sessionHeaders(userId);
  const { verifier, challenge } = pkcePair();
  const query = new URLSearchParams({
    response_type: "code",
    client_id: cliClientId,
    redirect_uri: cliRedirectUri,
    scope: "openid offline_access",
    state: "state",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: notesResource,
  });
  const authorize = await source.handler(
    new Request(`${baseUrl}/api/auth/oauth2/authorize?${query.toString()}`, {
      headers: browserHeaders,
      redirect: "manual",
    }),
  );
  const code = new URL(
    authorize.headers.get("location") ?? "",
  ).searchParams.get("code");
  const response = await requestToken({
    grant_type: "authorization_code",
    code: code ?? "",
    redirect_uri: cliRedirectUri,
    client_id: cliClientId,
    code_verifier: verifier,
    resource: notesResource,
  });
  return { response, browserHeaders };
}

async function refreshTokenFor(userId: string) {
  const { response, browserHeaders } = await signInThroughCli(userId);
  const tokens = (await response.json()) as Record<string, string>;
  return { refreshToken: tokens.refresh_token ?? "", browserHeaders };
}

function refresh(refreshToken: string): Promise<Response> {
  return requestToken({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: cliClientId,
    resource: notesResource,
  });
}

async function createPerson(): Promise<string> {
  const id = randomUUID();
  await createUser(id);
  return id;
}

async function signedLoginQuery(): Promise<URLSearchParams> {
  const { query } = pkceAuthorization({
    clientId: cliClientId,
    redirectUri: cliRedirectUri,
    resource: notesResource,
  });
  const authorize = await source.handler(
    new Request(`${baseUrl}/api/auth/oauth2/authorize?${query.toString()}`, {
      redirect: "manual",
    }),
  );
  return new URL(authorize.headers.get("location") ?? "", baseUrl).searchParams;
}

function googleSignIn(oauthQuery: URLSearchParams) {
  return {
    provider: "google" as const,
    callbackURL: "https://notes.apps.example.test/",
    errorCallbackURL: "https://notes.apps.example.test/",
    oauth_query: oauthQuery.toString(),
  };
}

let systemHeaders: Headers;
let personId: string;

beforeAll(async () => {
  await createUser(defaultSystemUserId);
  personId = randomUUID();
  await createUser(personId);
  systemHeaders = await sessionHeaders(defaultSystemUserId);
  await source.auth.api.adminCreateOAuthResource({
    headers: systemHeaders,
    body: { identifier: notesResource, name: "notes" },
  });
  await requestedClientId.run(cliClientId, () =>
    source.auth.api.adminCreateOAuthClient({
      headers: systemHeaders,
      body: {
        application_type: "native",
        token_endpoint_auth_method: "none",
        redirect_uris: [cliRedirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        scope: "openid offline_access",
        skip_consent: true,
        resources: [notesResource],
      },
    }),
  );
});

describe("PostgresBetterAuthSource", () => {
  it("answers the ok route through its handler", async () => {
    const response = await source.handler(
      new Request(`${baseUrl}/api/auth/ok`),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("finds no session for a request without a session cookie", async () => {
    await expect(source.getSession(new Headers())).resolves.toBeNull();
  });

  it("gets a session with its cookies but no set-auth-jwt header", async () => {
    await createUser("session-reader");
    const headers = await sessionHeaders("session-reader");

    const { session, setCookies } = await source.getSessionWithCookies(headers);
    const response = await source.handler(
      new Request(`${baseUrl}/api/auth/get-session`, { headers }),
    );

    expect(session?.user.id).toBe("session-reader");
    expect(setCookies).toEqual([]);
    expect(response.headers.get("set-auth-jwt")).toBeNull();
  });

  it("starts Google sign-in for a signed authorization query", async () => {
    const started = await source.signInSocial(
      googleSignIn(await signedLoginQuery()),
    );

    expect(new URL(started?.url ?? "").origin).toBe(
      "https://accounts.google.com",
    );
  });

  it("starts no sign-in for a tampered authorization query", async () => {
    const query = await signedLoginQuery();
    query.set("scope", "openid offline_access email");

    await expect(source.signInSocial(googleSignIn(query))).resolves.toBeNull();
  });

  it("keeps throwing a sign-in error other than a bad signature", async () => {
    const signIn = {
      ...googleSignIn(await signedLoginQuery()),
      provider: "github" as "google",
    };

    await expect(source.signInSocial(signIn)).rejects.toMatchObject({
      status: "NOT_FOUND",
    });
  });

  it("serves a JWKS from the migrated jwks table", async () => {
    const jwks = await source.getJwks();

    expect(jwks.keys).toEqual([
      expect.objectContaining({ kty: "OKP", crv: "Ed25519" }),
    ]);
  });

  it("verifies a token it signed with the key from its JWKS", async () => {
    const token = await source.signAccessToken(
      { sub: "alice", aud: notesResource, roles: [] },
      300,
    );

    const { payload } = await jwtVerify(token, (header, flattened) =>
      source.getVerificationKey(header, flattened),
    );

    expect(payload).toMatchObject({ sub: "alice", aud: notesResource });
  });

  it("finds no verification key for an unknown kid", async () => {
    const { privateKey } = await generateKeyPair("EdDSA");
    const token = await new SignJWT({ sub: "mallory" })
      .setProtectedHeader({ alg: "EdDSA", kid: "unknown-kid" })
      .sign(privateKey);

    await expect(
      jwtVerify(token, (header, flattened) =>
        source.getVerificationKey(header, flattened),
      ),
    ).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
  });

  it("stops verifying a token a few minutes after its key leaves the JWKS", async () => {
    const rotatingSource = new PostgresBetterAuthSource({
      ...options,
      pool: rotatingPool,
      principalRoles: new PostgresPrincipalRolesSource(
        new PostgresDbSource({ pool: rotatingPool }),
      ),
    });
    const token = await rotatingSource.signAccessToken(
      { sub: "alice", aud: notesResource, roles: [] },
      60 * 60,
    );
    const verify = () =>
      jwtVerify(token, (header, flattened) =>
        rotatingSource.getVerificationKey(header, flattened),
      );
    await verify();

    await rotatingPool.query("DELETE FROM jwks");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 10 * 60 * 1000);

      await expect(verify()).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses to create a resource for a user who is not the system user", async () => {
    await expect(
      source.auth.api.adminCreateOAuthResource({
        headers: await sessionHeaders(personId),
        body: { identifier: "https://other.apps.example.test" },
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("creates a new system session for an admin call after the last one is deleted", async () => {
    const last = await source.getSession(await source.systemSessionHeaders());
    const { internalAdapter } = await source.auth.$context;
    await internalAdapter.deleteSession(last?.session.token ?? "");

    await expect(source.listOAuthResources()).resolves.toEqual(
      expect.any(Array),
    );
  });

  it("issues a resource-bound EdDSA JWT and a refresh token through code and PKCE", async () => {
    const { response } = await signInThroughCli(personId);
    const tokens = (await response.json()) as Record<string, string>;
    const claims = decodeJwt(tokens.access_token ?? "");

    expect(response.status).toBe(200);
    expect(tokens.refresh_token).toEqual(expect.any(String));
    expect(decodeProtectedHeader(tokens.access_token ?? "")).toMatchObject({
      typ: "at+jwt",
      alg: "EdDSA",
    });
    expect(claims).toMatchObject({
      iss: baseUrl,
      sub: personId,
      client_id: "insaeng-cli",
    });
    expect(claims.aud).toContain(notesResource);
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(300);
  });

  it("refuses prompt=consent with consent_required at the client's redirect URI", async () => {
    const browserHeaders = await sessionHeaders(personId);
    const { query } = pkceAuthorization({
      clientId: cliClientId,
      redirectUri: cliRedirectUri,
      resource: notesResource,
    });
    query.set("prompt", "consent");
    const authorize = await source.handler(
      new Request(`${baseUrl}/api/auth/oauth2/authorize?${query.toString()}`, {
        headers: browserHeaders,
        redirect: "manual",
      }),
    );

    const consentPage = await source.handler(
      new Request(new URL(authorize.headers.get("location") ?? "", baseUrl), {
        headers: browserHeaders,
        redirect: "manual",
      }),
    );
    const location = new URL(consentPage.headers.get("location") ?? "");

    expect(consentPage.status).toBe(302);
    expect(`${location.origin}${location.pathname}`).toBe(cliRedirectUri);
    expect(Object.fromEntries(location.searchParams)).toEqual({
      error: "consent_required",
      error_description: "consent is not offered; omit prompt=consent",
      state: "state",
      iss: baseUrl,
    });
  });

  it("refuses a tampered consent query without redirecting", async () => {
    const signed = await signedLoginQuery();
    signed.set("redirect_uri", "https://attacker.example.test/callback");

    const consentPage = await source.handler(
      new Request(
        `${baseUrl}/api/auth/insaeng/consent-required?${signed.toString()}`,
        { redirect: "manual" },
      ),
    );

    expect(consentPage.status).toBe(400);
    expect(consentPage.headers.get("location")).toBeNull();
  });

  it("refuses a banned user's refresh token", async () => {
    const userId = await createPerson();
    const { refreshToken } = await refreshTokenFor(userId);

    await source.updateUser(userId, { banned: true });
    const response = await refresh(refreshToken);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_grant",
    });
  });

  it("refuses the refresh token of a user banned through the admin plugin", async () => {
    const adminId = await createPerson();
    await source.updateUser(adminId, { role: "admin" });
    const userId = await createPerson();
    const { refreshToken } = await refreshTokenFor(userId);

    await source.auth.api.banUser({
      headers: await sessionHeaders(adminId),
      body: { userId },
    });
    const response = await refresh(refreshToken);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "invalid_grant",
    });
  });

  it("keeps refreshing for a user whose other fields change", async () => {
    const userId = await createPerson();
    const { refreshToken } = await refreshTokenFor(userId);

    await source.updateUser(userId, { role: "user", banned: false });
    const response = await refresh(refreshToken);

    expect(response.status).toBe(200);
  });

  it("keeps refreshing after the user signs out of the browser", async () => {
    const userId = await createPerson();
    const { refreshToken, browserHeaders } = await refreshTokenFor(userId);

    const signOut = await source.handler(
      new Request(`${baseUrl}/api/auth/sign-out`, {
        method: "POST",
        headers: browserHeaders,
      }),
    );
    const response = await refresh(refreshToken);

    expect(signOut.status).toBe(200);
    await expect(source.getSession(browserHeaders)).resolves.toBeNull();
    expect(response.status).toBe(200);
  });

  it("ends only the replayed chain when a rotated refresh token is replayed", async () => {
    const userId = await createPerson();
    const laptop = await refreshTokenFor(userId);
    const phone = await refreshTokenFor(userId);
    const rotated = (await (
      await refresh(laptop.refreshToken)
    ).json()) as Record<string, string>;

    const replay = await refresh(laptop.refreshToken);
    const rotatedRefresh = await refresh(rotated.refresh_token ?? "");
    const phoneRefresh = await refresh(phone.refreshToken);

    expect(replay.status).toBe(400);
    expect(rotatedRefresh.status).toBe(400);
    expect(phoneRefresh.status).toBe(200);
  });

  it("issues a client-credentials JWT to a private_key_jwt client", async () => {
    const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
      crv: "Ed25519",
      extractable: true,
    });
    const jwk = {
      ...(await exportJWK(publicKey)),
      kid: "notes-1",
      alg: "EdDSA",
      use: "sig",
    };
    await requestedClientId.run("notes-service", () =>
      source.auth.api.adminCreateOAuthClient({
        headers: systemHeaders,
        body: {
          token_endpoint_auth_method: "private_key_jwt",
          jwks: { keys: [jwk] },
          grant_types: ["client_credentials"],
          client_credentials_scopes: ["service"],
          resources: [notesResource],
        },
      }),
    );
    const assertion = await new SignJWT()
      .setProtectedHeader({ alg: "EdDSA", kid: "notes-1" })
      .setIssuer("notes-service")
      .setSubject("notes-service")
      .setAudience(tokenEndpoint)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("60s")
      .sign(privateKey);

    const response = await requestToken({
      grant_type: "client_credentials",
      client_id: "notes-service",
      client_assertion_type:
        "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: assertion,
      resource: notesResource,
    });
    const tokens = (await response.json()) as Record<string, string>;
    const claims = decodeJwt(tokens.access_token ?? "");

    expect(response.status).toBe(200);
    expect(decodeProtectedHeader(tokens.access_token ?? "").typ).toBe("at+jwt");
    expect(claims).toMatchObject({
      client_id: "notes-service",
      aud: notesResource,
      scope: "service",
    });
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(300);
  });

  it("issues a resource-bound JWT and a refresh token for an approved device code", async () => {
    const clientId = await createDeviceClient();
    const deviceCode = await requestDeviceCode(clientId);

    const approval = await approveDevice(deviceCode.user_code ?? "", personId);
    const response = await pollDeviceToken(
      clientId,
      deviceCode.device_code ?? "",
    );
    const tokens = (await response.json()) as Record<string, string>;
    const claims = decodeJwt(tokens.access_token ?? "");

    expect(deviceCode.verification_uri).toBe(`${baseUrl}/device`);
    expect(approval.status).toBe(200);
    expect(response.status).toBe(200);
    expect(tokens.refresh_token).toEqual(expect.any(String));
    expect(decodeProtectedHeader(tokens.access_token ?? "")).toMatchObject({
      typ: "at+jwt",
      alg: "EdDSA",
    });
    expect(claims).toMatchObject({ sub: personId, client_id: clientId });
    expect(claims.aud).toContain(notesResource);
  });

  it("tells a device polling faster than the interval to slow down", async () => {
    const clientId = await createDeviceClient();
    const deviceCode = await requestDeviceCode(clientId);

    const first = await pollDeviceToken(clientId, deviceCode.device_code ?? "");
    const second = await pollDeviceToken(
      clientId,
      deviceCode.device_code ?? "",
    );

    expect(deviceCode.interval).toBe(5);
    await expect(first.json()).resolves.toMatchObject({
      error: "authorization_pending",
    });
    expect(second.status).toBe(400);
    await expect(second.json()).resolves.toMatchObject({ error: "slow_down" });
  });

  it("refuses requests while its tables are missing", async () => {
    const unmigrated = new PostgresBetterAuthSource({
      ...options,
      pool: emptyPool,
      principalRoles: new PostgresPrincipalRolesSource(
        new PostgresDbSource({ pool: emptyPool }),
      ),
    });

    await expect(unmigrated.getSession(new Headers())).rejects.toThrow(
      "Database schema mismatch",
    );
  });
});
