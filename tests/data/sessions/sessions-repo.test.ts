import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { BetterAuthSessionsRepo } from "../../../src/data/sessions/sessions-repo.js";
import { PostgresBetterAuthSource } from "../../../src/data/sources/better-auth/better-auth-source.js";
import { NodePgMigrationSource } from "../../../src/data/sources/db/migration-source.js";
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

const source = new PostgresBetterAuthSource({
  pool,
  baseUrl: "https://auth.apps.example.test",
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
});
const repo = new BetterAuthSessionsRepo(source);

const dayInMs = 24 * 60 * 60 * 1000;

interface SignedInUser {
  userId: string;
  cookieHeader: string;
  expiresAt: Date;
}

async function signIn(
  email: string,
  fields: Record<string, unknown> = {},
): Promise<SignedInUser> {
  const context = await source.auth.$context;
  const user = await context.internalAdapter.createUser(
    {
      email,
      name: `Name of ${email}`,
      emailVerified: true,
      ...fields,
    },
    { method: "test" },
  );
  const session = await context.internalAdapter.createSession(user.id);
  const signature = await makeSignature(session.token, context.secret);
  const value = encodeURIComponent(`${session.token}.${signature}`);
  return {
    userId: user.id,
    cookieHeader: `${context.authCookies.sessionToken.name}=${value}`,
    expiresAt: session.expiresAt,
  };
}

async function ban(userId: string, banExpires: Date | null): Promise<void> {
  const context = await source.auth.$context;
  await context.internalAdapter.updateUser(userId, {
    banned: true,
    banExpires,
  });
}

describe("BetterAuthSessionsRepo", () => {
  it("finds a signed-in user's session", async () => {
    const signedIn = await signIn("person@example.test");

    await expect(
      repo.findByCookieHeader(signedIn.cookieHeader),
    ).resolves.toEqual({
      userId: signedIn.userId,
      email: "person@example.test",
      name: "Name of person@example.test",
      isAdmin: false,
      isBanned: false,
      expiresAt: signedIn.expiresAt,
    });
  });

  it("marks an admin among several roles", async () => {
    const signedIn = await signIn("admin@example.test", {
      role: "user,admin",
    });

    await expect(
      repo.findByCookieHeader(signedIn.cookieHeader),
    ).resolves.toMatchObject({ isAdmin: true });
  });

  it("marks a user banned without an end", async () => {
    const signedIn = await signIn("banned@example.test");
    await ban(signedIn.userId, null);

    await expect(
      repo.findByCookieHeader(signedIn.cookieHeader),
    ).resolves.toMatchObject({ isBanned: true });
  });

  it("marks a user banned until a future time", async () => {
    const signedIn = await signIn("suspended@example.test");
    await ban(signedIn.userId, new Date(Date.now() + dayInMs));

    await expect(
      repo.findByCookieHeader(signedIn.cookieHeader),
    ).resolves.toMatchObject({ isBanned: true });
  });

  it("treats a ban that has ended as lifted", async () => {
    const signedIn = await signIn("pardoned@example.test");
    await ban(signedIn.userId, new Date(Date.now() - dayInMs));

    await expect(
      repo.findByCookieHeader(signedIn.cookieHeader),
    ).resolves.toMatchObject({ isBanned: false });
  });

  it.each([undefined, ""])(
    "finds no session for the cookie header %j",
    async (cookieHeader) => {
      await expect(
        repo.findByCookieHeader(cookieHeader),
      ).resolves.toBeUndefined();
    },
  );

  it("finds no session for a cookie with a bad signature", async () => {
    const signedIn = await signIn("forger@example.test");
    const forged = signedIn.cookieHeader.replace(/\.[^.]+$/, ".forged");

    await expect(repo.findByCookieHeader(forged)).resolves.toBeUndefined();
  });
});
