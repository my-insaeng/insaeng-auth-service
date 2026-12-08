import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../src/main.js";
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

describe("main", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it("answers a token request without a session cookie with a 401 problem", async () => {
    const service = await main(env);

    const response = await fetch(
      `http://localhost:${String(service.port)}/api/auth/token`,
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json",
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

  it("rejects when the config is invalid", async () => {
    await expect(main({ PORT: "0", LOG_LEVEL: "silent" })).rejects.toThrow(
      "Invalid config",
    );
  });
});
