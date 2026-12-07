import { fileURLToPath } from "node:url";
import pg from "pg";
import { describe, expect, it, vi } from "vitest";
import { NodePgMigrationSource } from "../../../../src/data/sources/db/migration-source.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const fixtures = (name: string) =>
  fileURLToPath(
    new URL(`../../../fixtures/migrations/${name}`, import.meta.url),
  );

const ordered = fixtures("ordered");
const newerOnly = fixtures("newer-only");

const silentLogger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });

type SilentLogger = ReturnType<typeof silentLogger>;

function loggedMigrations(logger: SilentLogger): string[] {
  return logger.info.mock.calls.flatMap(([fields]: unknown[]) =>
    typeof fields === "object" && fields !== null && "migrations" in fields
      ? (fields.migrations as string[])
      : [],
  );
}

async function appliedNames(databaseUrl: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await client.query<{ name: string }>(
      "SELECT name FROM pgmigrations ORDER BY id",
    );
    return result.rows.map(({ name }) => name);
  } finally {
    await client.end();
  }
}

const concurrentDatabase = await freshDatabase();
const outOfOrderDatabase = await freshDatabase();
const rerunDatabase = await freshDatabase();

describe("NodePgMigrationSource", () => {
  it("applies each migration exactly once across concurrent calls", async () => {
    const loggers = [silentLogger(), silentLogger()];

    await Promise.all(
      loggers.map((logger) =>
        new NodePgMigrationSource({
          databaseUrl: concurrentDatabase,
          dir: ordered,
          logger,
        }).run(),
      ),
    );

    expect(loggers.flatMap(loggedMigrations).toSorted()).toEqual([
      "1_create_widgets",
      "2_create_gadgets",
    ]);
    expect(await appliedNames(concurrentDatabase)).toEqual([
      "1_create_widgets",
      "2_create_gadgets",
    ]);
  });

  it("rejects an older migration added after a newer one was applied", async () => {
    const logger = silentLogger();
    await new NodePgMigrationSource({
      databaseUrl: outOfOrderDatabase,
      dir: newerOnly,
      logger,
    }).run();

    await expect(
      new NodePgMigrationSource({
        databaseUrl: outOfOrderDatabase,
        dir: ordered,
        logger,
      }).run(),
    ).rejects.toThrow(
      "Not run migration 1_create_widgets is preceding already run migration 2_create_gadgets",
    );
    expect(await appliedNames(outOfOrderDatabase)).toEqual([
      "2_create_gadgets",
    ]);
  });

  it("applies nothing when rerun", async () => {
    const options = {
      databaseUrl: rerunDatabase,
      dir: ordered,
    };
    await new NodePgMigrationSource({
      ...options,
      logger: silentLogger(),
    }).run();
    const rerunLogger = silentLogger();

    await new NodePgMigrationSource({ ...options, logger: rerunLogger }).run();

    expect(rerunLogger.info).toHaveBeenCalledWith(
      { migrations: [] },
      "migrations applied",
    );
    expect(await appliedNames(rerunDatabase)).toEqual([
      "1_create_widgets",
      "2_create_gadgets",
    ]);
  });
});
