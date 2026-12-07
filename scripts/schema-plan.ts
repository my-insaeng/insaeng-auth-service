import { execFile } from "node:child_process";
import path from "node:path";
import { env } from "node:process";
import { promisify } from "node:util";
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import pg from "pg";
import {
  NodePgMigrationSource,
  type MigrationLogger,
} from "../src/data/sources/db/migration-source.js";
import { pgschemaBinary, repoRoot } from "./pgschema.js";

const execFileAsync = promisify(execFile);

export const migrationsDir = path.join(repoRoot, "migrations");

const schemaRoot = path.join(repoRoot, "schema", "index.sql");

const planDatabase = "pgschema_plan";

const quietLogger: MigrationLogger = {
  info: () => undefined,
  warn: (...args: unknown[]) => {
    console.warn(...args);
  },
  error: (...args: unknown[]) => {
    console.error(...args);
  },
};

async function createPlanDatabase(container: StartedPostgreSqlContainer) {
  const client = new pg.Client({
    connectionString: container.getConnectionUri(),
  });
  await client.connect();
  try {
    await client.query(`CREATE DATABASE ${planDatabase}`);
  } finally {
    await client.end();
  }
}

async function runPlan(
  container: StartedPostgreSqlContainer,
  binary: string,
): Promise<string> {
  const host = container.getHost();
  const port = String(container.getPort());
  const user = container.getUsername();

  const { stdout } = await execFileAsync(
    binary,
    [
      "plan",
      "--host",
      host,
      "--port",
      port,
      "--db",
      container.getDatabase(),
      "--user",
      user,
      "--sslmode",
      "disable",
      "--plan-host",
      host,
      "--plan-port",
      port,
      "--plan-db",
      planDatabase,
      "--plan-user",
      user,
      "--plan-sslmode",
      "disable",
      "--file",
      schemaRoot,
      "--output-sql",
      "stdout",
      "--no-color",
    ],
    {
      cwd: repoRoot,
      env: {
        ...env,
        PGPASSWORD: container.getPassword(),
        PGSCHEMA_PLAN_PASSWORD: container.getPassword(),
      },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return stdout.trim();
}

export async function planSchemaChange(): Promise<string> {
  const binary = await pgschemaBinary();
  const container = await new PostgreSqlContainer("postgres:18").start();
  try {
    await createPlanDatabase(container);
    await new NodePgMigrationSource({
      databaseUrl: container.getConnectionUri(),
      dir: migrationsDir,
      logger: quietLogger,
    }).run();
    return await runPlan(container, binary);
  } finally {
    await container.stop();
  }
}
