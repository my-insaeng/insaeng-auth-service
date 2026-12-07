import pg from "pg";
import { describe, expect, it } from "vitest";
import { freshDatabase } from "./fresh-database.js";

async function query<T extends pg.QueryResultRow>(url: string, sql: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(sql)).rows;
  } finally {
    await client.end();
  }
}

const first = await freshDatabase();
const second = await freshDatabase();

describe("freshDatabase", () => {
  it("returns a distinct test_<random> database each call", () => {
    expect(new URL(first).pathname).toMatch(/^\/test_[0-9a-f]{32}$/);
    expect(new URL(second).pathname).toMatch(/^\/test_[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
  });

  it("isolates tables between databases", async () => {
    await query(first, "CREATE TABLE isolation_probe (id int)");

    const probe = (url: string) =>
      query<{ table: string | null }>(
        url,
        "SELECT to_regclass('public.isolation_probe')::text AS table",
      );

    expect(await probe(first)).toEqual([{ table: "isolation_probe" }]);
    expect(await probe(second)).toEqual([{ table: null }]);
  });
});
