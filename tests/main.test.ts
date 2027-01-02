import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRemoteJWKSet, jwtVerify } from "jose";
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

function notesReader(): Promise<{ userId: string; cookie: string }> {
  return withProvider(async ({ instance }, db) => {
    const flow = new BetterAuthFlow(instance);
    const userId = await flow.createUser();
    await new PostgresGrantsRepo(db).add({
      userId,
      app: notesIdentity,
      role: "reader",
    });
    const cookie = (await flow.sessionHeaders(userId)).get("cookie") ?? "";
    return { userId, cookie };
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

  it("serves discovery metadata for the configured base URL at the host root", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/.well-known/openid-configuration`,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      issuer: env.BASE_URL,
    });
    await service.stop();
  });

  it("sends /login to Google with the configured client, base URL and cookie domain", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/login`,
      { redirect: "manual" },
    );
    const location = new URL(response.headers.get("location") ?? "");

    expect(response.status).toBe(302);
    expect(location.origin).toBe("https://accounts.google.com");
    expect(Object.fromEntries(location.searchParams)).toMatchObject({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: `${env.BASE_URL}/api/auth/callback/google`,
    });
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringContaining(`; Domain=${env.COOKIE_DOMAIN};`),
    ]);
    await service.stop();
  });

  it("passes a session with a role on a registered app at /verify with a minted at+jwt", async () => {
    const service = await main(env, { registryPath: await notesRegistry() });
    const baseUrl = `http://localhost:${String(service.port)}`;
    const { userId, cookie } = await notesReader();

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
    expect(payload).toMatchObject({
      sub: userId,
      roles: ["reader"],
      email: `${userId}@example.test`,
      name: userId,
    });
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

  it("rejects when the config is invalid", async () => {
    await expect(main({ PORT: "0", LOG_LEVEL: "silent" })).rejects.toThrow(
      "Invalid config",
    );
  });
});
