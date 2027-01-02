import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import { decodeJwt, decodeProtectedHeader } from "jose";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthHttpSource } from "../../../../src/data/sources/better-auth/better-auth-http-source.js";
import { PostgresBetterAuthInstanceSource } from "../../../../src/data/sources/better-auth/better-auth-instance-source.js";
import { PostgresBetterAuthUsersSource } from "../../../../src/data/sources/better-auth/better-auth-users-source.js";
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
const emptyDatabaseUrl = await freshDatabase();

const baseUrl = "https://auth.apps.example.test";

const migratedPool = new pg.Pool({ connectionString: migratedDatabaseUrl });
const emptyPool = new pg.Pool({ connectionString: emptyDatabaseUrl });
afterAll(() => Promise.all([migratedPool.end(), emptyPool.end()]));

const options = {
  baseUrl,
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
};

const instance = new PostgresBetterAuthInstanceSource({
  ...options,
  pool: migratedPool,
  principalRoles: new PostgresPrincipalRolesSource(
    new PostgresDbSource({ pool: migratedPool }),
  ),
});
const users = new PostgresBetterAuthUsersSource(instance);
const http = new PostgresBetterAuthHttpSource(instance);
const { defaultSystemUserId, requestedClientId } =
  PostgresBetterAuthInstanceSource;
const context = await instance.auth.$context;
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
  return http.handler(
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
  const client = await instance.auth.api.adminCreateOAuthClient({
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
  const response = await http.handler(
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
  await http.handler(
    new Request(
      `${baseUrl}/api/auth/device?${new URLSearchParams({ user_code: userCode }).toString()}`,
      { headers },
    ),
  );
  headers.set("content-type", "application/json");
  return http.handler(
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

async function authorizeCli(browserHeaders: Headers) {
  const { query, verifier } = pkceAuthorization({
    clientId: cliClientId,
    redirectUri: cliRedirectUri,
    resource: notesResource,
  });
  const authorize = await http.handler(
    new Request(`${baseUrl}/api/auth/oauth2/authorize?${query.toString()}`, {
      headers: browserHeaders,
      redirect: "manual",
    }),
  );
  const location = new URL(authorize.headers.get("location") ?? "", baseUrl);
  return { location, verifier };
}

function redeemCliCode({
  location,
  verifier,
}: Awaited<ReturnType<typeof authorizeCli>>): Promise<Response> {
  return requestToken({
    grant_type: "authorization_code",
    code: location.searchParams.get("code") ?? "",
    redirect_uri: cliRedirectUri,
    client_id: cliClientId,
    code_verifier: verifier,
    resource: notesResource,
  });
}

async function signInThroughCli(userId: string) {
  const browserHeaders = await sessionHeaders(userId);
  const response = await redeemCliCode(await authorizeCli(browserHeaders));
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
  const authorize = await http.handler(
    new Request(`${baseUrl}/api/auth/oauth2/authorize?${query.toString()}`, {
      redirect: "manual",
    }),
  );
  return new URL(authorize.headers.get("location") ?? "", baseUrl).searchParams;
}

let systemHeaders: Headers;
let personId: string;

beforeAll(async () => {
  await createUser(defaultSystemUserId);
  personId = randomUUID();
  await createUser(personId);
  systemHeaders = await sessionHeaders(defaultSystemUserId);
  await instance.auth.api.adminCreateOAuthResource({
    headers: systemHeaders,
    body: { identifier: notesResource, name: "notes" },
  });
  await requestedClientId.run(cliClientId, () =>
    instance.auth.api.adminCreateOAuthClient({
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

describe("PostgresBetterAuthInstanceSource", () => {
  it("names the session cookie better-auth sets", async () => {
    const { authCookies } = await instance.auth.$context;

    expect(instance.sessionCookieName).toBe(authCookies.sessionToken.name);
    expect(instance.sessionCookieName).toBe(
      "__Secure-better-auth.session_token",
    );
  });

  it("refuses to create a resource for a user who is not the system user", async () => {
    await expect(
      instance.auth.api.adminCreateOAuthResource({
        headers: await sessionHeaders(personId),
        body: { identifier: "https://other.apps.example.test" },
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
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
    const authorize = await http.handler(
      new Request(`${baseUrl}/api/auth/oauth2/authorize?${query.toString()}`, {
        headers: browserHeaders,
        redirect: "manual",
      }),
    );

    const consentPage = await http.handler(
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

    const consentPage = await http.handler(
      new Request(
        `${baseUrl}/api/auth/insaeng/consent-required?${signed.toString()}`,
        { redirect: "manual" },
      ),
    );

    expect(consentPage.status).toBe(400);
    expect(consentPage.headers.get("location")).toBeNull();
  });

  it.each([
    ["a permanent ban", null],
    ["an unexpired ban", new Date(Date.now() + 60_000)],
  ])(
    "refuses to authorize a client for a surviving session under %s",
    async (_ban, banExpires) => {
      const userId = await createPerson();
      const browserHeaders = await sessionHeaders(userId);
      await users.updateUser(userId, { banned: true, banExpires });

      const { location } = await authorizeCli(browserHeaders);

      expect(`${location.origin}${location.pathname}`).toBe(cliRedirectUri);
      expect(Object.fromEntries(location.searchParams)).toEqual({
        error: "access_denied",
        error_description: "the user is banned",
        state: "state",
        iss: baseUrl,
      });
    },
  );

  it("refuses to redeem a banned user's code while their session survives", async () => {
    const userId = await createPerson();
    const authorization = await authorizeCli(await sessionHeaders(userId));
    await users.updateUser(userId, { banned: true });

    const response = await redeemCliCode(authorization);

    expect(authorization.location.searchParams.get("code")).toEqual(
      expect.any(String),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "invalid_grant",
      error_description: "the user is banned",
    });
  });

  it("signs in a user whose ban has expired", async () => {
    const userId = await createPerson();
    const browserHeaders = await sessionHeaders(userId);
    await users.updateUser(userId, {
      banned: true,
      banExpires: new Date(Date.now() - 60_000),
    });

    const response = await redeemCliCode(await authorizeCli(browserHeaders));

    expect(response.status).toBe(200);
  });

  it("keeps refreshing for a user whose other fields change", async () => {
    const userId = await createPerson();
    const { refreshToken } = await refreshTokenFor(userId);

    await users.updateUser(userId, { role: "user", banned: false });
    const response = await refresh(refreshToken);

    expect(response.status).toBe(200);
  });

  it("keeps refreshing after the user signs out of the browser", async () => {
    const userId = await createPerson();
    const { refreshToken, browserHeaders } = await refreshTokenFor(userId);

    const signOut = await http.handler(
      new Request(`${baseUrl}/api/auth/sign-out`, {
        method: "POST",
        headers: browserHeaders,
      }),
    );
    const response = await refresh(refreshToken);

    expect(signOut.status).toBe(200);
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
    const unmigrated = new PostgresBetterAuthInstanceSource({
      ...options,
      pool: emptyPool,
      principalRoles: new PostgresPrincipalRolesSource(
        new PostgresDbSource({ pool: emptyPool }),
      ),
    });

    await expect(
      unmigrated.auth.api.getSession({ headers: new Headers() }),
    ).rejects.toThrow("Database schema mismatch");
  });
});

describe("PostgresBetterAuthInstanceSource.parseRoles", () => {
  it("splits the admin plugin's comma-separated roles and trims each", () => {
    expect(
      PostgresBetterAuthInstanceSource.parseRoles("user, admin ,owner"),
    ).toEqual(["user", "admin", "owner"]);
  });

  it("reads a single role", () => {
    expect(PostgresBetterAuthInstanceSource.parseRoles("admin")).toEqual([
      "admin",
    ]);
  });

  it.each([null, undefined, "", " , "])("reads %j as no roles", (role) => {
    expect(PostgresBetterAuthInstanceSource.parseRoles(role)).toEqual([]);
  });
});
