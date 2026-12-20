import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { BetterAuthSessionsRepo } from "../../../src/data/sessions/sessions-repo.js";
import { PostgresBetterAuthInstanceSource } from "../../../src/data/sources/better-auth/better-auth-instance-source.js";
import { PostgresBetterAuthSignInSource } from "../../../src/data/sources/better-auth/better-auth-sign-in-source.js";
import { PostgresPrincipalRolesSource } from "../../../src/data/sources/db/principal-roles-source.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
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

const instance = new PostgresBetterAuthInstanceSource({
  pool,
  baseUrl: "https://auth.apps.example.test",
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
  principalRoles: new PostgresPrincipalRolesSource(
    new PostgresDbSource({ pool }),
  ),
});
const source = new PostgresBetterAuthSignInSource(instance);
const repo = new BetterAuthSessionsRepo(source);

const dayInMs = 24 * 60 * 60 * 1000;

interface SignedInUser {
  userId: string;
  sessionToken: string;
  cookieHeader: string;
  expiresAt: Date;
}

async function signIn(
  email: string,
  fields: Record<string, unknown> = {},
): Promise<SignedInUser> {
  const context = await instance.auth.$context;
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
    sessionToken: session.token,
    cookieHeader: `${context.authCookies.sessionToken.name}=${value}`,
    expiresAt: session.expiresAt,
  };
}

async function ban(userId: string, banExpires: Date | null): Promise<void> {
  const context = await instance.auth.$context;
  await context.internalAdapter.updateUser(userId, {
    banned: true,
    banExpires,
  });
}

describe("BetterAuthSessionsRepo", () => {
  it("finds a signed-in user's session in better-auth's shape without its token", async () => {
    const signedIn = await signIn("person@example.test", {
      role: "user,admin",
    });

    const { current, setCookies } = await repo.findByCookieHeader(
      signedIn.cookieHeader,
    );

    expect(current).toMatchObject({
      session: {
        userId: signedIn.userId,
        expiresAt: signedIn.expiresAt,
        ipAddress: "",
        userAgent: "",
        impersonatedBy: null,
      },
      user: {
        id: signedIn.userId,
        email: "person@example.test",
        name: "Name of person@example.test",
        image: null,
        emailVerified: true,
        role: "user,admin",
        banned: false,
        banReason: null,
        banExpires: null,
      },
    });
    expect(current?.session).not.toHaveProperty("token");
    expect(setCookies).toEqual([]);
  });

  it("finds a banned user's ban and its end", async () => {
    const signedIn = await signIn("suspended@example.test");
    const banExpires = new Date(Date.now() + dayInMs);
    await ban(signedIn.userId, banExpires);

    const { current } = await repo.findByCookieHeader(signedIn.cookieHeader);

    expect(current?.user).toMatchObject({ banned: true, banExpires });
  });

  it("refreshes the session cookie once a day has passed", async () => {
    const signedIn = await signIn("returning@example.test");
    const context = await instance.auth.$context;
    await context.internalAdapter.updateSession(signedIn.sessionToken, {
      expiresAt: new Date(Date.now() + 6 * dayInMs - 60_000),
    });

    const { current, setCookies } = await repo.findByCookieHeader(
      signedIn.cookieHeader,
    );

    expect(current?.session.expiresAt.getTime()).toBeGreaterThan(
      Date.now() + 6 * dayInMs,
    );
    expect(setCookies).toEqual([
      expect.stringMatching(
        /^__Secure-better-auth\.session_token=.+; Max-Age=604800; Domain=apps\.example\.test; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
      ),
    ]);
  });

  it.each([undefined, ""])(
    "finds no session for the cookie header %j",
    async (cookieHeader) => {
      await expect(repo.findByCookieHeader(cookieHeader)).resolves.toEqual({
        current: null,
        setCookies: [],
      });
    },
  );

  it("finds no session for a cookie with a bad signature", async () => {
    const signedIn = await signIn("forger@example.test");
    const forged = signedIn.cookieHeader.replace(/\.[^.]+$/, ".forged");

    await expect(repo.findByCookieHeader(forged)).resolves.toMatchObject({
      current: null,
    });
  });
});
