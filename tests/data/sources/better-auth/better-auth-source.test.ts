import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import { NodePgMigrationSource } from "../../../../src/data/sources/db/migration-source.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const migrationsDir = fileURLToPath(
  new URL("../../../../migrations", import.meta.url),
);
const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const migratedDatabaseUrl = await freshDatabase();
await new NodePgMigrationSource({
  databaseUrl: migratedDatabaseUrl,
  dir: migrationsDir,
  logger: silentLogger,
}).run();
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

const source = new PostgresBetterAuthSource({ ...options, pool: migratedPool });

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

  it("serves a JWKS from the migrated jwks table", async () => {
    const jwks = await source.getJwks();

    expect(jwks.keys).toEqual([
      expect.objectContaining({ kty: "OKP", crv: "Ed25519" }),
    ]);
  });

  it("refuses requests while its tables are missing by default", async () => {
    const unmigrated = new PostgresBetterAuthSource({
      ...options,
      pool: emptyPool,
    });

    await expect(unmigrated.getSession(new Headers())).rejects.toThrow(
      "Database schema mismatch",
    );
  });
});
