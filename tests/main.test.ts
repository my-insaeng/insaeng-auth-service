import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRemoteJWKSet, jwtVerify, UnsecuredJWT } from "jose";
import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DbSource } from "../src/data/sources/db/db-source.js";
import { PostgresGrantsRepo } from "../src/data/grants/grants-repo.js";
import { ProviderRegistryStoreRepo } from "../src/data/registry/registry-store-repo.js";
import { PostgresPrincipalRolesSource } from "../src/data/sources/db/principal-roles-source.js";
import { PostgresDbSource } from "../src/data/sources/db/db-source.js";
import { main } from "../src/main.js";
import {
  BetterAuthFlow,
  type BetterAuthSources,
  betterAuthSources,
} from "./support/better-auth-flow.js";
import { freshDatabase } from "./support/fresh-database.js";

const databaseUrl = await freshDatabase();

const env = {
  DATABASE_URL: databaseUrl,
  BASE_URL: "https://auth.apps.insaeng.test",
  BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
  GOOGLE_CLIENT_ID: "google-client-id",
  GOOGLE_CLIENT_SECRET: "google-client-secret",
  COOKIE_DOMAIN: "apps.insaeng.test",
  PORT: "0",
  LOG_LEVEL: "silent",
};

async function terminateOtherConnections(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `SELECT pg_terminate_backend(pid)
       FROM pg_stat_activity
       WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );
  } finally {
    await client.end();
  }
}

async function insertUser(email: string): Promise<void> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", role)
       VALUES ($1, $1, $1, true, 'user')`,
      [email],
    );
  } finally {
    await client.end();
  }
}

async function roleOf(email: string): Promise<string | null> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ role: string | null }>(
      `SELECT role FROM "user" WHERE email = $1`,
      [email],
    );
    return rows[0]?.role ?? null;
  } finally {
    await client.end();
  }
}

async function makeSessionsDueForRenewal(): Promise<void> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(
      `UPDATE session SET "expiresAt" = now() + interval '5 days'`,
    );
  } finally {
    await client.end();
  }
}

function requestUrl(input: string | URL | Request): string {
  return input instanceof Request ? input.url : input.toString();
}

async function signUpWithGoogle(origin: string, email: string) {
  const started = await fetch(`${origin}/api/auth/sign-in/social`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "google",
      callbackURL: "https://notes.apps.insaeng.test/",
    }),
  });
  const { url } = (await started.json()) as { url: string };
  const state = new URL(url).searchParams.get("state") ?? "";
  const stateCookie = started.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  const idToken = new UnsecuredJWT({ email, email_verified: true, name: email })
    .setSubject(email)
    .setIssuer("https://accounts.google.com")
    .setAudience(env.GOOGLE_CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime("1h")
    .encode();
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
    requestUrl(input) === "https://oauth2.googleapis.com/token"
      ? Promise.resolve(
          Response.json({
            access_token: "google-access-token",
            token_type: "Bearer",
            expires_in: 3600,
            id_token: idToken,
          }),
        )
      : realFetch(input, init),
  );
  return realFetch(
    `${origin}/api/auth/callback/google?state=${state}&code=google-code`,
    { headers: { Cookie: stateCookie }, redirect: "manual" },
  );
}

const notesHost = "notes.apps.insaeng.test";
const notesIdentity = `https://${notesHost}`;

async function writeRegistry(registry: unknown): Promise<string> {
  const file = join(
    await mkdtemp(join(tmpdir(), "registry-")),
    "registry.json",
  );
  await writeFile(file, JSON.stringify(registry));
  return file;
}

const declaredNotes = {
  name: "notes",
  host: notesHost,
  displayName: "Notes",
  roles: [{ name: "reader", description: "Reads notes" }],
};

function notesRegistry(): Promise<string> {
  return writeRegistry({ apps: [declaredNotes], clients: [] });
}

async function withProvider<T>(
  use: (sources: BetterAuthSources, db: DbSource) => Promise<T>,
): Promise<T> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const db = new PostgresDbSource({ pool });
    const sources = betterAuthSources({
      pool,
      baseUrl: env.BASE_URL,
      secret: env.BETTER_AUTH_SECRET,
      googleClientId: env.GOOGLE_CLIENT_ID,
      googleClientSecret: env.GOOGLE_CLIENT_SECRET,
      cookieDomain: env.COOKIE_DOMAIN,
      principalRoles: new PostgresPrincipalRolesSource(db),
    });
    return await use(sources, db);
  } finally {
    await pool.end();
  }
}

function sessionCookieWithNotesRole(): Promise<string> {
  return withProvider(async ({ instance }, db) => {
    const flow = new BetterAuthFlow(instance);
    const userId = await flow.createUser();
    await new PostgresGrantsRepo(db).add({
      userId,
      app: notesIdentity,
      role: "reader",
    });
    return (await flow.sessionHeaders(userId)).get("cookie") ?? "";
  });
}

const notesCli = {
  clientId: "notes-cli",
  redirectUri: "http://127.0.0.1/callback",
  resource: notesIdentity,
};

function notesWithCliRegistry(): Promise<string> {
  return writeRegistry({
    apps: [declaredNotes],
    clients: [
      {
        name: notesCli.clientId,
        type: "public",
        redirectUris: [notesCli.redirectUri],
        grantTypes: ["authorization_code", "refresh_token"],
        apps: [declaredNotes.name],
      },
    ],
  });
}

function notesReaderSignedInThroughCli() {
  return withProvider(async ({ instance }, db) => {
    const flow = new BetterAuthFlow(instance);
    const userId = await flow.createUser();
    await new PostgresGrantsRepo(db).add({
      userId,
      app: notesIdentity,
      role: "reader",
    });
    const cookie = (await flow.sessionHeaders(userId)).get("cookie") ?? "";
    const { body } = await flow.signInWithPkce(userId, notesCli);
    return { userId, cookie, providerToken: body.access_token ?? "" };
  });
}

describe("main", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("syncs the apps in registry.json into the provider before it serves", async () => {
    const service = await main(env, { registryPath: await notesRegistry() });
    await service.stop();

    const apps = await withProvider(({ registry }, db) =>
      new ProviderRegistryStoreRepo(registry, db).listApps(),
    );
    expect(apps).toContainEqual({
      identity: notesIdentity,
      name: "notes",
      displayName: "Notes",
      roles: [{ name: "reader", description: "Reads notes" }],
      enabled: true,
    });
  });

  it.each([
    [
      "does not match its schema",
      { apps: [{ name: "notes" }], clients: [] },
      "does not match its schema",
    ],
    [
      "declares an app twice",
      { apps: [declaredNotes, declaredNotes], clients: [] },
      "Declared registry is invalid",
    ],
    [
      "declares a client the provider refuses",
      {
        apps: [declaredNotes],
        clients: [
          {
            name: "notes-service",
            type: "service",
            jwks: [{ kty: "oct", kid: "sym", k: "c2VjcmV0" }],
          },
        ],
      },
      "Could not store client notes-service: jwks must contain only public asymmetric keys",
    ],
  ])(
    "refuses to start when registry.json %s",
    async (_case, registry, message) => {
      const end = vi.spyOn(pg.Pool.prototype, "end");

      await expect(
        main(env, { registryPath: await writeRegistry(registry) }),
      ).rejects.toThrow(message);
      expect(end).toHaveBeenCalledOnce();
    },
  );

  it("serves readiness from the database and ends the pool on stop", async () => {
    const end = vi.spyOn(pg.Pool.prototype, "end");

    const service = await main(env);
    const response = await fetch(
      `http://localhost:${String(service.port)}/readyz`,
    );

    expect(response.status).toBe(200);
    await expect(service.stop()).resolves.toBeUndefined();
    expect(end).toHaveBeenCalledOnce();
    expect(end.mock.contexts[0]).toMatchObject({ ended: true });
  });

  it("serves the OpenAPI document for every route", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/openapi.json`,
    );

    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths)).toContain("/verify");
    await service.stop();
  });

  it("starts Google sign-in against the migrated database", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/api/auth/sign-in/social`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: "google",
          callbackURL: "https://notes.apps.insaeng.test/",
        }),
      },
    );
    const { url } = (await response.json()) as { url: string };

    expect(response.status).toBe(200);
    expect(new URL(url).origin).toBe("https://accounts.google.com");
    expect(new URL(url).searchParams.get("redirect_uri")).toBe(
      "https://auth.apps.insaeng.test/api/auth/callback/google",
    );
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(
        /^__Secure-better-auth\.state=.+; Max-Age=300; Domain=apps\.insaeng\.test; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
      ),
    ]);
    await service.stop();
  });

  it("answers get-session without a session cookie with null", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/api/auth/get-session`,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toBeNull();
    await service.stop();
  });

  it("serves the JWKS from the migrated database", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/api/auth/jwks`,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      keys: [expect.objectContaining({ kty: "OKP", crv: "Ed25519" })],
    });
    await service.stop();
  });

  it.each(["oauth-authorization-server", "openid-configuration"])(
    "serves the %s metadata at the host root with only served endpoints",
    async (document) => {
      const service = await main(env);

      const response = await fetch(
        `http://localhost:${String(service.port)}/.well-known/${document}`,
      );

      expect(response.status).toBe(200);
      const metadata = (await response.json()) as Record<string, unknown>;
      expect(metadata).toMatchObject({
        issuer: env.BASE_URL,
        token_endpoint: `${env.BASE_URL}/api/auth/oauth2/token`,
        jwks_uri: `${env.BASE_URL}/api/auth/jwks`,
      });
      expect(metadata).not.toHaveProperty("introspection_endpoint");
      expect(metadata).not.toHaveProperty("end_session_endpoint");
      expect(metadata).not.toHaveProperty("device_authorization_endpoint");
      await service.stop();
    },
  );

  it("answers a token request without a session cookie with 401", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/api/auth/token`,
    );

    expect(response.status).toBe(401);
    await service.stop();
  });

  it("passes a session with a role on a registered app at /verify with a minted at+jwt", async () => {
    const service = await main(env, { registryPath: await notesRegistry() });
    const baseUrl = `http://localhost:${String(service.port)}`;
    const cookie = await sessionCookieWithNotesRole();

    const response = await fetch(`${baseUrl}/verify`, {
      headers: {
        "X-Forwarded-Host": notesHost,
        "X-Forwarded-Method": "GET",
        Accept: "application/json",
        Cookie: cookie,
      },
    });

    expect(response.status).toBe(200);
    const token = /^Bearer (.+)$/.exec(
      response.headers.get("authorization") ?? "",
    )?.[1];
    const { payload, protectedHeader } = await jwtVerify(
      token ?? "",
      createRemoteJWKSet(new URL(`${baseUrl}/api/auth/jwks`)),
      { issuer: env.BASE_URL, audience: notesIdentity, typ: "at+jwt" },
    );
    expect(protectedHeader.alg).toBe("EdDSA");
    expect(payload.roles).toEqual(["reader"]);
    await service.stop();
  });

  it("returns the renewed session cookie at /verify once a session is a day old", async () => {
    const service = await main(env, { registryPath: await notesRegistry() });
    const cookie = await sessionCookieWithNotesRole();
    await makeSessionsDueForRenewal();

    const response = await fetch(
      `http://localhost:${String(service.port)}/verify`,
      {
        headers: {
          "X-Forwarded-Host": notesHost,
          "X-Forwarded-Method": "GET",
          Cookie: cookie,
        },
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([
      `${cookie}; Max-Age=604800; Domain=apps.insaeng.test; Path=/; HttpOnly; Secure; SameSite=Lax`,
    ]);
    await service.stop();
  });

  it("gives a provider token the gate token's claims for the same user and app", async () => {
    const service = await main(env, {
      registryPath: await notesWithCliRegistry(),
    });
    const baseUrl = `http://localhost:${String(service.port)}`;
    const { userId, cookie, providerToken } =
      await notesReaderSignedInThroughCli();
    const response = await fetch(`${baseUrl}/verify`, {
      headers: {
        "X-Forwarded-Host": notesHost,
        "X-Forwarded-Method": "GET",
        Accept: "application/json",
        Cookie: cookie,
      },
    });
    const gateToken = /^Bearer (.+)$/.exec(
      response.headers.get("authorization") ?? "",
    )?.[1];
    const jwks = createRemoteJWKSet(new URL(`${baseUrl}/api/auth/jwks`));
    const verified = { issuer: env.BASE_URL, audience: notesIdentity };
    const gate = await jwtVerify(gateToken ?? "", jwks, verified);
    const provider = await jwtVerify(providerToken, jwks, verified);

    expect(gate.payload).toMatchObject({
      sub: userId,
      aud: notesIdentity,
      roles: ["reader"],
      email: `${userId}@example.test`,
      name: userId,
    });
    expect(provider.payload).toMatchObject({
      sub: userId,
      client_id: notesCli.clientId,
      roles: gate.payload.roles,
      email: gate.payload.email,
      name: gate.payload.name,
    });
    expect(provider.payload.aud).toEqual(
      expect.arrayContaining([notesIdentity]),
    );
    await service.stop();
  });

  it("refuses /verify for an app stored after start because it serves the apps loaded at start", async () => {
    const service = await main(env);
    await withProvider(({ registry }, db) =>
      new ProviderRegistryStoreRepo(registry, db).upsertApp({
        identity: notesIdentity,
        name: "notes",
        displayName: "Notes",
        roles: [{ name: "reader", description: "Reads notes" }],
        enabled: true,
      }),
    );
    const cookie = await sessionCookieWithNotesRole();

    const response = await fetch(
      `http://localhost:${String(service.port)}/verify`,
      {
        headers: {
          "X-Forwarded-Host": notesHost,
          "X-Forwarded-Method": "GET",
          Accept: "application/json",
          Cookie: cookie,
        },
      },
    );

    expect(response.status).toBe(403);
    expect(await response.text()).toContain(
      "The requested host is not a registered, enabled app.",
    );
    await service.stop();
  });

  it("redirects an HTML request without credentials at /verify to /login", async () => {
    const service = await main(env, { registryPath: await notesRegistry() });

    const response = await fetch(
      `http://localhost:${String(service.port)}/verify`,
      {
        redirect: "manual",
        headers: {
          "X-Forwarded-Host": notesHost,
          "X-Forwarded-Proto": "https",
          "X-Forwarded-Uri": "/notes",
          Accept: "text/html",
        },
      },
    );

    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe(`${env.BASE_URL}/login`);
    expect(location.searchParams.get("redirect")).toBe(
      `${notesIdentity}/notes`,
    );
    await service.stop();
  });

  it("keeps the devices list behind the session cookie", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/api/devices`,
    );

    expect(response.status).toBe(401);
    await service.stop();
  });

  it("returns a declined Google sign-in to the app with its error and expires the state cookie", async () => {
    const service = await main(env);
    const origin = `http://localhost:${String(service.port)}`;
    const started = await fetch(`${origin}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "google",
        callbackURL: "https://notes.apps.insaeng.test/",
      }),
    });
    const { url } = (await started.json()) as { url: string };
    const state = new URL(url).searchParams.get("state") ?? "";
    const stateCookie = started.headers.getSetCookie()[0]?.split(";")[0] ?? "";

    const response = await fetch(
      `${origin}/api/auth/callback/google?state=${state}&error=access_denied`,
      { headers: { Cookie: stateCookie }, redirect: "manual" },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://notes.apps.insaeng.test/?error=access_denied",
    );
    expect(response.headers.getSetCookie()).toEqual([
      "__Secure-better-auth.state=; Max-Age=0; Domain=apps.insaeng.test; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
    await service.stop();
  });

  it("signs out over HTTP and expires the session cookies", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/api/auth/sign-out`,
      { method: "POST" },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(response.headers.getSetCookie()).toEqual(
      expect.arrayContaining([
        "__Secure-better-auth.session_token=; Max-Age=0; Domain=apps.insaeng.test; Path=/; HttpOnly; Secure; SameSite=Lax",
      ]),
    );
    await service.stop();
  });

  it("keeps serving after an idle database client fails", async () => {
    const service = await main(env);
    const readyz = `http://localhost:${String(service.port)}/readyz`;
    await fetch(readyz);

    await terminateOtherConnections(databaseUrl);

    await vi.waitFor(async () => {
      expect((await fetch(readyz)).status).toBe(200);
    });
    await service.stop();
  });

  it("promotes listed, verified users to admin on start and leaves others alone", async () => {
    await (await main(env)).stop();
    await insertUser("listed@example.test");
    await insertUser("unlisted@example.test");

    const service = await main({
      ...env,
      BOOTSTRAP_ADMIN_EMAILS: " Listed@Example.test ,",
    });
    await service.stop();

    await expect(roleOf("listed@example.test")).resolves.toBe("admin");
    await expect(roleOf("unlisted@example.test")).resolves.toBe("user");
  });

  it("promotes a listed user who signs up after start on the next start", async () => {
    const listedEnv = { ...env, BOOTSTRAP_ADMIN_EMAILS: "Late@Example.test" };
    const service = await main(listedEnv);

    const signedUp = await signUpWithGoogle(
      `http://localhost:${String(service.port)}`,
      "late@example.test",
    );
    await service.stop();

    expect(signedUp.status).toBe(302);
    await expect(roleOf("late@example.test")).resolves.toBe("user");

    await (await main(listedEnv)).stop();

    await expect(roleOf("late@example.test")).resolves.toBe("admin");
  });

  it("rejects when the config is invalid", async () => {
    await expect(main({ PORT: "0", LOG_LEVEL: "silent" })).rejects.toThrow(
      "Invalid config",
    );
  });
});
