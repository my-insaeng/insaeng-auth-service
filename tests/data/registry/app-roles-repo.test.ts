import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { PostgresAppRolesRepo } from "../../../src/data/registry/app-roles-repo.js";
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
const db = new PostgresDbSource({ pool });
const repo = new PostgresAppRolesRepo(db);

const notes = "https://notes.apps.jaewonyang.com";
const photos = "https://photos.apps.jaewonyang.com";
const reader = { name: "reader", description: "Reads notes" };
const writer = { name: "writer", description: "Writes notes" };
const viewer = { name: "viewer", description: "Views photos" };

beforeEach(async () => {
  await db.query("TRUNCATE app_role", [], z.never());
});

describe("PostgresAppRolesRepo", () => {
  it("lists no roles for an app it has never stored", async () => {
    await expect(repo.listByApp(notes)).resolves.toEqual([]);
    await expect(repo.listAll()).resolves.toEqual(new Map());
  });

  it("lists an app's stored roles by name", async () => {
    await repo.replaceForApp(notes, [writer, reader]);

    await expect(repo.listByApp(notes)).resolves.toEqual([reader, writer]);
  });

  it("lists every app's roles keyed by app identity", async () => {
    await repo.replaceForApp(notes, [reader, writer]);
    await repo.replaceForApp(photos, [viewer]);

    await expect(repo.listAll()).resolves.toEqual(
      new Map([
        [notes, [reader, writer]],
        [photos, [viewer]],
      ]),
    );
  });

  it("replaces an app's role set, updating, adding and removing roles", async () => {
    await repo.replaceForApp(notes, [reader, writer]);
    const renamedReader = { name: "reader", description: "Reads every note" };
    const admin = { name: "admin", description: "Manages notes" };

    await repo.replaceForApp(notes, [renamedReader, admin]);

    await expect(repo.listByApp(notes)).resolves.toEqual([
      admin,
      renamedReader,
    ]);
  });

  it("leaves other apps' roles alone when replacing one app's roles", async () => {
    await repo.replaceForApp(notes, [reader]);
    await repo.replaceForApp(photos, [viewer]);

    await repo.replaceForApp(notes, []);

    await expect(repo.listAll()).resolves.toEqual(
      new Map([[photos, [viewer]]]),
    );
  });

  it("gives the same result when the same role set is replaced twice", async () => {
    await repo.replaceForApp(notes, [reader, writer]);
    await repo.replaceForApp(notes, [reader, writer]);

    await expect(repo.listByApp(notes)).resolves.toEqual([reader, writer]);
  });
});
