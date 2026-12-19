import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { PostgresGrantsRepo } from "../../../src/data/grants/grants-repo.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
import { NodePgMigrationSource } from "../../../src/data/sources/db/migration-source.js";
import { freshDatabase } from "../../support/fresh-database.js";
import { aUserGrant } from "../../support/grants/fake-repo.js";
import { describeGrantsRepoContract } from "../../support/grants/grants-repo-contract.js";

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
const repo = new PostgresGrantsRepo(db);

async function seedUsers(): Promise<void> {
  await db.query('TRUNCATE "user" CASCADE', [], z.never());
  await db.query(
    `INSERT INTO "user" (id, name, email, "emailVerified")
     VALUES ('alice', 'Alice', 'alice@example.com', true),
            ('bob', 'Bob', 'bob@example.com', true)`,
    [],
    z.never(),
  );
}

describeGrantsRepoContract("PostgresGrantsRepo", async () => {
  await seedUsers();
  return repo;
});

describe("PostgresGrantsRepo", () => {
  beforeEach(seedUsers);

  it("lists grants by user, app and role", async () => {
    const aliceReadsNotes = aUserGrant();
    const aliceReadsPhotos = aUserGrant({
      app: "https://photos.apps.jaewonyang.com",
    });
    const bobReads = aUserGrant({ userId: "bob" });
    const bobWrites = aUserGrant({ userId: "bob", role: "writer" });
    await repo.add(bobWrites);
    await repo.add(aliceReadsPhotos);
    await repo.add(bobReads);
    await repo.add(aliceReadsNotes);

    await expect(repo.listAll()).resolves.toEqual([
      aliceReadsNotes,
      aliceReadsPhotos,
      bobReads,
      bobWrites,
    ]);
  });

  it("deletes a user's grants with the user", async () => {
    await repo.add(aUserGrant());
    await repo.add(aUserGrant({ role: "writer" }));
    await repo.add(aUserGrant({ userId: "bob" }));

    await db.query(`DELETE FROM "user" WHERE id = 'alice'`, [], z.never());

    await expect(repo.listAll()).resolves.toEqual([
      aUserGrant({ userId: "bob" }),
    ]);
  });

  it("refuses a grant for a user that does not exist", async () => {
    await expect(
      repo.add(aUserGrant({ userId: "ghost-user" })),
    ).rejects.toThrow(/grant_user_id_fkey/);
  });
});
