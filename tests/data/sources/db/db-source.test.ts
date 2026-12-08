import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { PostgresDbSource } from "../../../../src/data/sources/db/db-source.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const databaseUrl = await freshDatabase();

const pool = new pg.Pool({ connectionString: databaseUrl });
afterAll(() => pool.end());
const db = new PostgresDbSource({ pool });

const widgetRow = z.object({ id: z.number().int(), name: z.string() });

describe("PostgresDbSource", () => {
  it("returns rows parsed by the row schema", async () => {
    const rows = await db.query(
      "SELECT $1::integer AS id, $2::text AS name",
      [7, "sprocket"],
      widgetRow,
    );

    expect(rows).toEqual([{ id: 7, name: "sprocket" }]);
  });

  it("throws when a row fails the row schema", async () => {
    await expect(
      db.query(
        "SELECT $1::text AS id, $2::text AS name",
        ["seven", "sprocket"],
        widgetRow,
      ),
    ).rejects.toThrow(z.ZodError);
  });

  it("pings true while the database is reachable", async () => {
    await expect(db.ping()).resolves.toBe(true);
  });

  it("pings false once its pool has ended", async () => {
    const endedPool = new pg.Pool({ connectionString: databaseUrl });
    await endedPool.end();

    await expect(
      new PostgresDbSource({ pool: endedPool }).ping(),
    ).resolves.toBe(false);
  });
});
