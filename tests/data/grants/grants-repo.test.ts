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

async function emptyGrants(): Promise<void> {
  await db.query('TRUNCATE "grant"', [], z.never());
}

describeGrantsRepoContract("PostgresGrantsRepo", async () => {
  await emptyGrants();
  return repo;
});

describe("PostgresGrantsRepo", () => {
  beforeEach(emptyGrants);

  it("lists grants by subject kind, subject, app and role", async () => {
    const clientReads = aUserGrant({ subject: { kind: "client", id: "cli" } });
    const aliceReadsNotes = aUserGrant();
    const aliceReadsPhotos = aUserGrant({
      app: "https://photos.apps.jaewonyang.com",
    });
    const bobReads = aUserGrant({ subject: { kind: "user", id: "bob" } });
    const bobWrites = aUserGrant({
      subject: { kind: "user", id: "bob" },
      role: "writer",
    });
    await repo.add(bobWrites);
    await repo.add(aliceReadsPhotos);
    await repo.add(clientReads);
    await repo.add(bobReads);
    await repo.add(aliceReadsNotes);

    await expect(repo.listAll()).resolves.toEqual([
      clientReads,
      aliceReadsNotes,
      aliceReadsPhotos,
      bobReads,
      bobWrites,
    ]);
  });

  it("rejects a subject kind other than user or client", async () => {
    await expect(
      db.query(
        `INSERT INTO "grant" (subject_kind, subject_id, app_identity, role)
         VALUES ('service', 'alice', 'https://notes.apps.jaewonyang.com', 'reader')`,
        [],
        z.never(),
      ),
    ).rejects.toThrow(/grant_subject_kind_check/);
  });
});
