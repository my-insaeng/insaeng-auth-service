import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { argv, env } from "node:process";
import { parseArgs, promisify } from "node:util";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { format } from "sql-formatter";
import { readIfPresent, repoRoot } from "./pgschema.js";

const execFileAsync = promisify(execFile);

const schemaFile = path.join(repoRoot, "schema", "better-auth.sql");
const configModule = path.join(repoRoot, "scripts", "auth-schema-config.ts");
const authCli = path.join(repoRoot, "node_modules", ".bin", "auth");

export type AuthSchemaMode = "write" | "check";

export function parseMode(args: string[]): AuthSchemaMode {
  const { values } = parseArgs({
    args,
    options: { check: { type: "boolean", default: false } },
  });
  return values.check ? "check" : "write";
}

export function normaliseSchema(sql: string): string {
  const formatted = format(sql, {
    language: "postgresql",
    keywordCase: "upper",
    dataTypeCase: "lower",
    tabWidth: 4,
  });
  const lines = formatted.split("\n").map((line) => line.trimEnd());
  return `${lines.join("\n").trim()}\n`;
}

export function isStale(
  committed: string | undefined,
  generated: string,
): boolean {
  return committed !== generated;
}

async function generateSchema(): Promise<string> {
  const container = await new PostgreSqlContainer("postgres:18").start();
  const outputDir = await mkdtemp(path.join(tmpdir(), "auth-schema-"));
  try {
    const output = path.join(outputDir, "better-auth.sql");
    await execFileAsync(
      authCli,
      ["generate", "--config", configModule, "--output", output, "--yes"],
      {
        cwd: repoRoot,
        env: {
          ...env,
          AUTH_SCHEMA_DATABASE_URL: container.getConnectionUri(),
        },
      },
    );
    return normaliseSchema(await readFile(output, "utf8"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
    await container.stop();
  }
}

async function run(mode: AuthSchemaMode): Promise<void> {
  const generated = await generateSchema();
  const relativeFile = path.relative(process.cwd(), schemaFile);

  if (mode === "write") {
    await writeFile(schemaFile, generated);
    console.log(`Wrote ${relativeFile}`);
    return;
  }

  const committed = (await readIfPresent(schemaFile))?.toString("utf8");
  if (isStale(committed, generated)) {
    console.error(
      `${relativeFile} is stale. Run \`pnpm auth:schema\`, then \`pnpm db:diff --name <change>\`.`,
    );
    process.exitCode = 1;
  } else {
    console.log(`${relativeFile} is up to date.`);
  }
}

if (import.meta.main) {
  await run(parseMode(argv.slice(2)));
}
