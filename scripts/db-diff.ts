import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { migrationFileContent } from "./migration-file.js";
import { migrationsDir, planSchemaChange } from "./schema-plan.js";

const migrationName = /^[a-z0-9]+(?:_[a-z0-9]+)*$/;

function parseName(): string {
  const { values } = parseArgs({
    options: { name: { type: "string" } },
  });
  const { name } = values;
  if (name === undefined || !migrationName.test(name)) {
    console.error(
      "Usage: pnpm db:diff --name <change>, where <change> is snake_case, like add_widgets",
    );
    process.exit(2);
  }
  return name;
}

function utcTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/\.\d{3}Z$/, "")
    .replaceAll(/[-T:]/g, "");
}

const name = parseName();
const plan = await planSchemaChange();

if (plan === "") {
  console.log("schema/ and migrations/ already match. No migration written.");
} else {
  await mkdir(migrationsDir, { recursive: true });
  const file = path.join(
    migrationsDir,
    `${utcTimestamp(new Date())}_${name}.sql`,
  );
  await writeFile(file, migrationFileContent(plan), { flag: "wx" });
  console.log(`Wrote ${path.relative(process.cwd(), file)}`);
}
