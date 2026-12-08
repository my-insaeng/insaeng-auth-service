import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import { createLocalJWKSet, jwtVerify } from "jose";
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

const baseUrl = "https://auth.apps.example.test";
const source = new PostgresBetterAuthSource({
  pool,
  baseUrl,
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
});
const repo = new BetterAuthTokensRepo(source);

async function signIn(email: string) {
  const context = await source.auth.$context;
  const user = await context.internalAdapter.createUser(
    { email, name: email, emailVerified: true },
    { method: "test" },
  );
  const session = await context.internalAdapter.createSession(user.id);
  const signature = await makeSignature(session.token, context.secret);
  const value = encodeURIComponent(`${session.token}.${signature}`);
  return {
    userId: user.id,
    cookieHeader: `${context.authCookies.sessionToken.name}=${value}`,
  };
}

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

  it("issues a JWT for a signed-in user that the JWKS verifies", async () => {
    const signedIn = await signIn("person@example.test");

    const token = await repo.issueForCookieHeader(signedIn.cookieHeader);
    const jwks = await repo.findJwks();
    const { payload, protectedHeader } = await jwtVerify(
      token ?? "",
      createLocalJWKSet({ keys: [...jwks.keys] }),
      { issuer: baseUrl },
    );

    expect(protectedHeader.alg).toBe("EdDSA");
    expect(payload.sub).toBe(signedIn.userId);
  });

  it("issues no token for a cookie with a bad signature", async () => {
    const signedIn = await signIn("forger@example.test");
    const forged = signedIn.cookieHeader.replace(/\.[^.]+$/, ".forged");

    await expect(repo.issueForCookieHeader(forged)).resolves.toBeUndefined();
  });
});
