import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { PostgresBetterAuthSource } from "../../../src/data/sources/better-auth/better-auth-source.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
import { NodePgMigrationSource } from "../../../src/data/sources/db/migration-source.js";
import { PostgresUserEventsRepo } from "../../../src/data/users/user-events-repo.js";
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
const db = new PostgresDbSource({ pool });
const repo = new PostgresUserEventsRepo(db);
const betterAuth = new PostgresBetterAuthSource({
  pool,
  baseUrl: "https://auth.apps.example.test",
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
});
const { internalAdapter } = await betterAuth.auth.$context;

async function signUp(email: string): Promise<string> {
  const user = await internalAdapter.createUser(
    { email, name: email, emailVerified: true },
    { method: "admin" },
  );
  return user.id;
}

function processedAt(eventId: string) {
  return db.query(
    "SELECT processed_at FROM user_created WHERE id = $1",
    [eventId],
    z.object({ processed_at: z.date() }),
  );
}

async function unprocessedSignUps() {
  const created = await repo.listUnprocessedCreated();
  return created.map(({ userId, email }) => ({ userId, email }));
}

beforeEach(async () => {
  await db.query('TRUNCATE user_created, "user" CASCADE', [], z.never());
});

describe("PostgresUserEventsRepo", () => {
  it("lists no events before anyone signs up", async () => {
    await expect(repo.listUnprocessedCreated()).resolves.toEqual([]);
  });

  it("lists every user better-auth creates, oldest first", async () => {
    const aliceId = await signUp("alice@example.test");
    const bobId = await signUp("bob@example.test");

    await expect(unprocessedSignUps()).resolves.toEqual([
      { userId: aliceId, email: "alice@example.test" },
      { userId: bobId, email: "bob@example.test" },
    ]);
  });

  it("stops listing an event once it is marked processed", async () => {
    await signUp("alice@example.test");
    const bobId = await signUp("bob@example.test");
    const [alice] = await repo.listUnprocessedCreated();

    await repo.markProcessed(alice?.id ?? "");

    await expect(unprocessedSignUps()).resolves.toEqual([
      { userId: bobId, email: "bob@example.test" },
    ]);
  });

  it("keeps the first processed time when an event is marked twice", async () => {
    await signUp("alice@example.test");
    const [alice] = await repo.listUnprocessedCreated();
    const eventId = alice?.id ?? "";

    await repo.markProcessed(eventId);
    const first = await processedAt(eventId);
    await repo.markProcessed(eventId);

    await expect(processedAt(eventId)).resolves.toEqual(first);
  });
});
