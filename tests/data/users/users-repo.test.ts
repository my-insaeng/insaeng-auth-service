import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../src/data/sources/better-auth/better-auth-source.js";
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

const source = new PostgresBetterAuthSource({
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
const { internalAdapter } = await source.auth.$context;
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

  it("reads any role other than admin as user", async () => {
    const created = await createUser();
    await setRoleDirectly(created.id, "user,admin");

    await expect(repo.findById(created.id)).resolves.toEqual(
      expect.objectContaining({ role: "user" }),
    );
  });

  it("marks only the internal system user as the system user", async () => {
    const created = await createUser();
    await source.systemSessionHeaders();

    await expect(
      repo.findById(PostgresBetterAuthSource.defaultSystemUserId),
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

  it("streams each user better-auth creates after the stream starts", async () => {
    const controller = new AbortController();
    const created = repo.created(controller.signal)[Symbol.asyncIterator]();
    const first = created.next();

    const alice = await createUser("alice.created@example.com");
    const bob = await createUser("bob.created@example.com");

    await expect(first).resolves.toEqual({
      done: false,
      value: {
        id: alice.id,
        email: "alice.created@example.com",
        emailVerified: true,
        name: "Alice",
        role: "user",
        banned: false,
        system: false,
      },
    });
    await expect(created.next()).resolves.toMatchObject({
      done: false,
      value: { id: bob.id },
    });
    controller.abort();
  });

  it("ends the stream without an error when the signal aborts", async () => {
    const controller = new AbortController();
    const created = repo.created(controller.signal)[Symbol.asyncIterator]();
    const next = created.next();

    controller.abort();

    await expect(next).resolves.toEqual({ done: true, value: undefined });
  });
});
