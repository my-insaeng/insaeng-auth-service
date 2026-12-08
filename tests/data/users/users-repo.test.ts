import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../src/data/sources/better-auth/better-auth-source.js";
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
});
const { internalAdapter } = await source.auth.$context;
const repo = new BetterAuthUsersRepo(source, new PostgresDbSource({ pool }));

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

async function unprocessedCreated(...userIds: string[]) {
  const created = await repo.listUnprocessedCreated();
  return created
    .filter((event) => userIds.includes(event.userId))
    .map(({ userId, email }) => ({ userId, email }));
}

async function createdEventId(userId: string): Promise<string> {
  const created = await repo.listUnprocessedCreated();
  return created.find((event) => event.userId === userId)?.id ?? "";
}

async function processedAt(eventId: string) {
  const { rows } = await pool.query<{ processed_at: Date | null }>(
    "SELECT processed_at FROM user_created WHERE id = $1",
    [eventId],
  );
  return rows;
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

  it("lists every created user as an unprocessed event, oldest first", async () => {
    const alice = await createUser("alice.created@example.com");
    const bob = await createUser("bob.created@example.com");

    await expect(unprocessedCreated(alice.id, bob.id)).resolves.toEqual([
      { userId: alice.id, email: "alice.created@example.com" },
      { userId: bob.id, email: "bob.created@example.com" },
    ]);
  });

  it("stops listing a created event once it is marked processed", async () => {
    const alice = await createUser();
    const bob = await createUser();

    await repo.markCreatedProcessed(await createdEventId(alice.id));

    await expect(unprocessedCreated(alice.id, bob.id)).resolves.toEqual([
      { userId: bob.id, email: bob.email },
    ]);
  });

  it("keeps the first processed time when an event is marked twice", async () => {
    const alice = await createUser();
    const eventId = await createdEventId(alice.id);

    await repo.markCreatedProcessed(eventId);
    const first = await processedAt(eventId);
    await repo.markCreatedProcessed(eventId);

    expect(first).toEqual([{ processed_at: expect.any(Date) as Date }]);
    await expect(processedAt(eventId)).resolves.toEqual(first);
  });
});
