import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthInstanceSource } from "../../../src/data/sources/better-auth/better-auth-instance-source.js";
import { PostgresBetterAuthRegistrySource } from "../../../src/data/sources/better-auth/better-auth-registry-source.js";
import { PostgresBetterAuthUsersSource } from "../../../src/data/sources/better-auth/better-auth-users-source.js";
import { PostgresPrincipalRolesSource } from "../../../src/data/sources/db/principal-roles-source.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
import { NodePgMigrationSource } from "../../../src/data/sources/db/migration-source.js";
import { BetterAuthUsersRepo } from "../../../src/data/users/users-repo.js";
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
const source = new PostgresBetterAuthUsersSource(instance);
const registry = new PostgresBetterAuthRegistrySource(instance);
const { internalAdapter } = await instance.auth.$context;
const repo = new BetterAuthUsersRepo(source);

async function createUser(email = `${randomUUID()}@example.com`) {
  return internalAdapter.createUser(
    {
      email,
      name: "Alice",
      emailVerified: true,
    },
    { method: "admin" },
  );
}

const refreshClientId = randomUUID();
await pool.query(
  `INSERT INTO "oauthClient" (id, "clientId", "redirectUris")
   VALUES ($1, $1, '[]')`,
  [refreshClientId],
);

async function issueRefreshToken(userId: string) {
  await pool.query(
    `INSERT INTO "oauthRefreshToken"
       (id, token, "clientId", "userId", "expiresAt", "createdAt", scopes)
     VALUES ($1, $1, $2, $3, now() + interval '1 day', now(), '[]')`,
    [randomUUID(), refreshClientId, userId],
  );
}

async function liveRefreshTokenCount(userId: string): Promise<number> {
  const { rows } = await pool.query<{ live: number }>(
    `SELECT count(*)::int AS live FROM "oauthRefreshToken"
     WHERE "userId" = $1 AND revoked IS NULL`,
    [userId],
  );
  return rows[0]?.live ?? 0;
}

async function setRoleDirectly(id: string, role: string) {
  await pool.query(`UPDATE "user" SET role = $1 WHERE id = $2`, [role, id]);
}

describe("BetterAuthUsersRepo", () => {
  it("finds a user by email whatever case it was signed up with", async () => {
    const created = await createUser("Mixed.Case@Example.COM");

    await expect(repo.findByEmail("mixed.case@example.com")).resolves.toEqual({
      id: created.id,
      email: "mixed.case@example.com",
      emailVerified: true,
      name: "Alice",
      role: "user",
      banned: false,
      system: false,
    });
    await expect(repo.findByEmail("MIXED.case@example.com")).resolves.toEqual(
      expect.objectContaining({ id: created.id }),
    );
  });

  it("finds no user for an unknown email or id", async () => {
    await expect(
      repo.findByEmail("nobody@example.com"),
    ).resolves.toBeUndefined();
    await expect(repo.findById(randomUUID())).resolves.toBeUndefined();
  });

  it("finds a user by id", async () => {
    const created = await createUser();

    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ id: created.id, email: created.email }),
    );
  });

  it("lists every user past a single page", async () => {
    const created = await Promise.all(
      Array.from({ length: 101 }, () => createUser()),
    );

    const listed = (await repo.list()).map((user) => user.id);

    expect(listed).toEqual(expect.arrayContaining(created.map((u) => u.id)));
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("sets and clears the admin role", async () => {
    const created = await createUser();

    await repo.setRole(created.id, "admin");
    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ role: "admin" }),
    );

    await repo.setRole(created.id, "user");
    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ role: "user" }),
    );
  });

  it("reads an admin among several roles as admin", async () => {
    const created = await createUser();
    await setRoleDirectly(created.id, "user, admin");

    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ role: "admin" }),
    );
  });

  it("reads any role other than admin as user", async () => {
    const created = await createUser();
    await setRoleDirectly(created.id, "user,administrator");

    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ role: "user" }),
    );
  });

  it("marks only the internal system user as the system user", async () => {
    const created = await createUser();
    await registry.systemSessionHeaders();

    await expect(
      repo.findById(PostgresBetterAuthInstanceSource.defaultSystemUserId),
    ).resolves.toEqual(expect.objectContaining({ system: true, role: "user" }));
    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ system: false }),
    );
  });

  it("bans a user and ends their sessions", async () => {
    const created = await createUser();
    await internalAdapter.createSession(created.id);
    await internalAdapter.createSession(created.id);
    await expect(
      internalAdapter.listSessions(created.id),
    ).resolves.toHaveLength(2);

    await repo.setBanned(created.id, true);

    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ banned: true }),
    );
    await expect(internalAdapter.listSessions(created.id)).resolves.toEqual([]);
  });

  it("revokes a banned user's refresh tokens", async () => {
    const created = await createUser();
    await issueRefreshToken(created.id);
    await issueRefreshToken(created.id);

    await repo.setBanned(created.id, true);

    await expect(liveRefreshTokenCount(created.id)).resolves.toBe(0);
  });

  it("keeps an unbanned user's refresh tokens", async () => {
    const created = await createUser();
    await issueRefreshToken(created.id);

    await repo.setBanned(created.id, false);

    await expect(liveRefreshTokenCount(created.id)).resolves.toBe(1);
  });

  it("unbans a user and clears the ban details", async () => {
    const created = await createUser();
    await internalAdapter.updateUser(created.id, {
      banned: true,
      banReason: "Spam",
      banExpires: new Date(Date.now() + 60_000),
    });

    await repo.setBanned(created.id, false);

    const { rows } = await pool.query<{
      banned: boolean;
      banReason: string | null;
      banExpires: Date | null;
    }>(`SELECT banned, "banReason", "banExpires" FROM "user" WHERE id = $1`, [
      created.id,
    ]);
    expect(rows).toEqual([
      { banned: false, banReason: null, banExpires: null },
    ]);
  });

  it("rejects changes to an unknown user", async () => {
    const id = randomUUID();

    await expect(repo.setRole(id, "admin")).rejects.toThrow(
      `Unknown user id ${id}`,
    );
    await expect(repo.setBanned(id, true)).rejects.toThrow(
      `Unknown user id ${id}`,
    );
  });
});
