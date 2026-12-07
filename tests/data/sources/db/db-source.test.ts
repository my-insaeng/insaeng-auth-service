import pg from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { PostgresDbSource } from "../../../../src/data/sources/db/db-source.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const databaseUrl = await freshDatabase();
const silentLogger = { warn: () => undefined };

const db = new PostgresDbSource({ databaseUrl, logger: silentLogger });
afterAll(() => db.close());

const widgetRow = z.object({ id: z.number().int(), name: z.string() });

async function terminateOtherConnections(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(
      `SELECT pg_terminate_backend(pid)
       FROM pg_stat_activity
       WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );
  } finally {
    await client.end();
  }
}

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

  it("pings false once closed", async () => {
    const closed = new PostgresDbSource({ databaseUrl, logger: silentLogger });
    await closed.close();

    await expect(closed.ping()).resolves.toBe(false);
  });

  it("logs a warning when an idle client fails", async () => {
    const warn = vi.fn();
    const watched = new PostgresDbSource({ databaseUrl, logger: { warn } });
    await watched.ping();

    await terminateOtherConnections(databaseUrl);

    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith(
        { err: expect.any(Error) as unknown },
        "idle database client failed",
      );
    });
    await watched.close();
  });
});
