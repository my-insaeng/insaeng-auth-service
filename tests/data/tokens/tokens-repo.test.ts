import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../src/data/sources/better-auth/better-auth-source.js";
import { NodePgMigrationSource } from "../../../src/data/sources/db/migration-source.js";
import { BetterAuthTokensRepo } from "../../../src/data/tokens/tokens-repo.js";
import { freshDatabase } from "../../support/fresh-database.js";

const migrationsDir = fileURLToPath(
  new URL("../../../migrations", import.meta.url),
);
const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const databaseUrl = await freshDatabase();
await new NodePgMigrationSource({
  databaseUrl,
  dir: migrationsDir,
  logger: silentLogger,
}).run();

const pool = new pg.Pool({ connectionString: databaseUrl });
afterAll(() => pool.end());

const repo = new BetterAuthTokensRepo(
  new PostgresBetterAuthSource({
    pool,
    baseUrl: "https://auth.apps.example.test",
    secret: "test-secret-that-is-at-least-32-characters-long",
    googleClientId: "google-client-id",
    googleClientSecret: "google-client-secret",
    cookieDomain: "apps.example.test",
  }),
);

describe("BetterAuthTokensRepo", () => {
  it("finds the public Ed25519 signing key and nothing private", async () => {
    const { keys } = await repo.findJwks();

    expect(keys).toEqual([
      {
        kid: expect.any(String) as string,
        kty: "OKP",
        alg: "EdDSA",
        crv: "Ed25519",
        x: expect.any(String) as string,
      },
    ]);
  });

  it("finds the same key on every call", async () => {
    const first = await repo.findJwks();

    await expect(repo.findJwks()).resolves.toEqual(first);
  });
});
