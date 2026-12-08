import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../src/main.js";
import { freshDatabase } from "./support/fresh-database.js";

const databaseUrl = await freshDatabase();

const env = {
  DATABASE_URL: databaseUrl,
  AUTH_ISSUER: "https://auth.insaeng.test",
  AUTH_AUDIENCE: "insaeng-service-template",
  AUTH_JWKS_URL: "https://auth.insaeng.test/.well-known/jwks.json",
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

  it("serves better-auth from the migrated database", async () => {
    const service = await main(env);
    const base = `http://localhost:${String(service.port)}`;

    const ok = await fetch(`${base}/api/auth/ok`);
    const admin = await fetch(`${base}/api/auth/admin/list-users`);

    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(admin.status).toBe(404);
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

  it("rejects when the config is invalid", async () => {
    await expect(main({ PORT: "0", LOG_LEVEL: "silent" })).rejects.toThrow(
      "Invalid config",
    );
  });
});
