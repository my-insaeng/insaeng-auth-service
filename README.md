# auth-service

An insaeng TypeScript service. It follows the layered layout in the [insaeng service architecture](https://github.com/my-insaeng/insaeng-service-config/blob/main/ARCHITECTURE.md) and the rules in [CLAUDE.md](CLAUDE.md).

## Scripts

| Script             | What it does                                                                        |
| ------------------ | ----------------------------------------------------------------------------------- |
| `pnpm dev`         | Runs `src/main.ts` with `tsx watch`, restarting on change.                          |
| `pnpm build`       | Compiles `src/` to `dist/` with `tsc`.                                              |
| `pnpm start`       | Runs the built service from `dist/main.js`.                                         |
| `pnpm lint`        | Runs ESLint and `prettier --check .`.                                               |
| `pnpm format`      | Formats every file with Prettier.                                                   |
| `pnpm typecheck`   | Type-checks the project with `tsc --noEmit`.                                        |
| `pnpm test`        | Runs the tests once with Vitest.                                                    |
| `pnpm db:diff`     | Writes a migration for `schema/` changes, named by `--name <change>`. Needs Docker. |
| `pnpm db:check`    | Fails when `schema/` and `migrations/` differ. Needs Docker.                        |
| `pnpm auth:schema` | Generates `schema/better-auth.sql`; `--check` fails when it is stale. Needs Docker. |
| `pnpm authz:types` | Generates `src/domain/authz/authz-entity.ts` from `authz/schema.cedarschema`.       |
| `pnpm authz:check` | Fails when `src/domain/authz/authz-entity.ts` is stale.                             |
