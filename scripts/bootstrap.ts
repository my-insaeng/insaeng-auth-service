import { execFile } from "node:child_process";
import { access, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  applyRepoSettings,
  parseRuleset,
  requireAdminRepo,
  runGh,
} from "./bootstrap-settings.js";
import { repoRoot } from "./pgschema.js";

const templateName = "insaeng-service-template";

const maxPackageNameLength = 214;

const kebabCase = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const notesPaths = [
  "src/domain/notes",
  "src/data/notes",
  "src/app/http/notes",
  "schema/notes.sql",
  "authz/policies/notes.cedar",
  "tests/domain/notes",
  "tests/data/notes",
  "tests/app/http/notes",
  "tests/support/notes",
] as const;

const notesWiringLines = [
  'import { randomUUID } from "node:crypto";',
  'import { NotesRoute } from "./app/http/notes/notes-route.js";',
  'import { PostgresNotesRepo } from "./data/notes/notes-repo.js";',
  'import { CreateNoteUseCaseImpl } from "./domain/notes/use-cases/create-note-use-case.js";',
  'import { GetNoteUseCaseImpl } from "./domain/notes/use-cases/get-note-use-case.js";',
  'import { ListNotesUseCaseImpl } from "./domain/notes/use-cases/list-notes-use-case.js";',
  'import { RemoveNoteUseCaseImpl } from "./domain/notes/use-cases/remove-note-use-case.js";',
  "const clock = { now: () => new Date() };",
  "const ids = { next: () => randomUUID() };",
  "const notesRepo = new PostgresNotesRepo(db);",
  "const { assertCan } = auth;",
  "const create = new CreateNoteUseCaseImpl(notesRepo, clock, ids, assertCan);",
  "const list = new ListNotesUseCaseImpl(notesRepo, assertCan);",
  "const get = new GetNoteUseCaseImpl(notesRepo, assertCan);",
  "const remove = new RemoveNoteUseCaseImpl(notesRepo, get, assertCan);",
  "routes: [new NotesRoute({ create, list, get, remove })],",
] as const;

const notesSchemaInclude = "\\i notes.sql";

const authzSchemaPath = "authz/schema.cedarschema";

const authzEntityPath = "src/domain/authz/authz-entity.ts";

const baseAuthzSchema = `entity Role;
entity User in [Role];
entity Client in [Role];
`;

const notesMigrationSuffix = "_notes.sql";

const bootstrapPaths = [
  "scripts/bootstrap.ts",
  "scripts/bootstrap-settings.ts",
] as const;

const rulesetPath = ".github/rulesets/main.json";

const readmeSectionsKept = new Set(["Scripts"]);

const architectureLink =
  "[insaeng service architecture](https://github.com/my-insaeng/insaeng-service-config/blob/main/ARCHITECTURE.md)";

interface PackageJson {
  name: string;
  scripts: Record<string, string>;
}

function fromRoot(relativePath: string): string {
  return path.join(repoRoot, relativePath);
}

async function exists(relativePath: string): Promise<boolean> {
  try {
    await access(fromRoot(relativePath));
    return true;
  } catch {
    return false;
  }
}

async function rewrite(
  relativePath: string,
  transform: (content: string) => string,
): Promise<void> {
  const file = fromRoot(relativePath);
  await writeFile(file, transform(await readFile(file, "utf8")));
}

async function remove(relativePath: string): Promise<void> {
  await rm(fromRoot(relativePath), { recursive: true });
}

function replaceOnce(
  content: string,
  search: string,
  replacement: string,
): string {
  const parts = content.split(search);
  if (parts.length !== 2) {
    throw new Error(
      `Expected "${search}" once, found it ${String(parts.length - 1)} times`,
    );
  }
  return parts.join(replacement);
}

function withoutLines(content: string, lines: readonly string[]): string {
  const kept = content.split("\n");
  for (const line of lines) {
    const index = kept.findIndex((candidate) => candidate.trim() === line);
    if (index === -1) {
      throw new Error(`Expected the line "${line}"`);
    }
    kept.splice(index, 1);
  }
  return kept.join("\n");
}

function parseName(args: readonly string[]): string {
  const [name] = args;
  if (
    args.length !== 1 ||
    name === undefined ||
    name.length > maxPackageNameLength ||
    !kebabCase.test(name)
  ) {
    console.error(
      "Usage: pnpm bootstrap <name>, where <name> is a kebab-case npm package name, like acme-billing",
    );
    process.exit(2);
  }
  return name;
}

async function refuseIfBootstrapped(): Promise<void> {
  if (!(await exists("src/domain/notes"))) {
    console.error(
      "The notes feature is already gone, so this repository has been bootstrapped. Nothing changed.",
    );
    process.exit(1);
  }
}

async function requireGitHubAdmin(): Promise<string> {
  try {
    return await requireAdminRepo(runGh);
  } catch (error) {
    console.error(
      `${error instanceof Error ? error.message : String(error)} Nothing changed.`,
    );
    process.exit(1);
  }
}

async function applyGitHubSettings(repo: string): Promise<string[]> {
  const ruleset = parseRuleset(await readFile(fromRoot(rulesetPath), "utf8"));
  return applyRepoSettings(runGh, repo, ruleset);
}

async function renamePackage(name: string): Promise<string> {
  await rewrite("package.json", (content) => {
    const packageJson = JSON.parse(content) as PackageJson;
    return `${JSON.stringify({ ...packageJson, name }, null, 2)}\n`;
  });
  return "package.json: renamed the package";
}

async function renameApiTitle(name: string): Promise<string> {
  await rewrite("src/app/http/http-server.ts", (content) =>
    replaceOnce(content, `"${templateName}"`, `"${name}"`),
  );
  return "src/app/http/http-server.ts: renamed the OpenAPI title";
}

function readmeSections(content: string): Map<string, string> {
  const sections = new Map<string, string>();
  for (const section of content.split(/^## /m).slice(1)) {
    const heading = section.slice(0, section.indexOf("\n"));
    sections.set(heading, `## ${section.trimEnd()}`);
  }
  return sections;
}

async function rewriteReadme(name: string): Promise<string> {
  await rewrite("README.md", (content) => {
    const kept = [...readmeSections(content)]
      .filter(([heading]) => readmeSectionsKept.has(heading))
      .map(([, section]) => section);
    const intro = `An insaeng TypeScript service. It follows the layered layout in the ${architectureLink} and the rules in [CLAUDE.md](CLAUDE.md).`;
    return `${[`# ${name}`, intro, ...kept].join("\n\n")}\n`;
  });
  return "README.md: described the service and dropped the template sections";
}

async function removeNotesPaths(): Promise<string[]> {
  for (const notesPath of notesPaths) {
    await remove(notesPath);
  }
  return notesPaths.map((notesPath) => `${notesPath}: removed`);
}

async function removeNotesMigrations(): Promise<string[]> {
  const migrations = (await readdir(fromRoot("migrations")))
    .filter((file) => file.endsWith(notesMigrationSuffix))
    .map((file) => path.posix.join("migrations", file));
  for (const migration of migrations) {
    await remove(migration);
  }
  return migrations.map((migration) => `${migration}: removed`);
}

async function removeNotesSchemaInclude(): Promise<string> {
  await rewrite("schema/index.sql", (content) => {
    const remaining = withoutLines(content, [notesSchemaInclude]);
    return remaining.trim() === "" ? "" : remaining;
  });
  return "schema/index.sql: dropped the notes include";
}

async function resetAuthz(): Promise<string[]> {
  await writeFile(fromRoot(authzSchemaPath), baseAuthzSchema);
  await promisify(execFile)("pnpm", ["authz:types"], { cwd: repoRoot });
  return [
    `${authzSchemaPath}: kept only the Role, User and Client entities`,
    `${authzEntityPath}: regenerated`,
  ];
}

async function unwireNotes(): Promise<string> {
  await rewrite("src/dependencies.ts", (content) =>
    withoutLines(content, notesWiringLines),
  );
  return "src/dependencies.ts: dropped the notes wiring";
}

async function removeBootstrap(): Promise<string[]> {
  await rewrite("package.json", (content) => {
    const packageJson = JSON.parse(content) as PackageJson;
    const scripts = { ...packageJson.scripts };
    delete scripts.bootstrap;
    return `${JSON.stringify({ ...packageJson, scripts }, null, 2)}\n`;
  });
  for (const bootstrapPath of bootstrapPaths) {
    await remove(bootstrapPath);
  }
  return [
    "package.json: dropped the bootstrap script",
    ...bootstrapPaths.map((bootstrapPath) => `${bootstrapPath}: removed`),
  ];
}

const name = parseName(process.argv.slice(2));
await refuseIfBootstrapped();
const repo = await requireGitHubAdmin();

const changes = [
  await renamePackage(name),
  await renameApiTitle(name),
  await rewriteReadme(name),
  ...(await applyGitHubSettings(repo)),
  ...(await removeNotesPaths()),
  ...(await removeNotesMigrations()),
  await removeNotesSchemaInclude(),
  ...(await resetAuthz()),
  await unwireNotes(),
  ...(await removeBootstrap()),
];

console.log(`Bootstrapped ${name}:`);
for (const change of changes) {
  console.log(`  ${change}`);
}
console.log("Review the changes with `git status`, then commit them.");
