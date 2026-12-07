# insaeng-service-template

Template for insaeng TypeScript services. A new service starts with the shared configs, the layered layout in the [insaeng service architecture](https://github.com/my-insaeng/insaeng-service-config/blob/main/ARCHITECTURE.md), and the rules in [CLAUDE.md](CLAUDE.md).

## Start a service

1. On this repository's GitHub page, choose **Use this template** > **Create a new repository**.
2. Pick the owner, name the repository after the service, and create it.
3. Clone the new repository and install its dependencies with `pnpm install`.
4. Follow [Bootstrap](#bootstrap) to make it your service.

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
| `pnpm authz:types` | Generates `src/domain/authz/authz-entity.ts` from `authz/schema.cedarschema`.       |
| `pnpm authz:check` | Fails when `src/domain/authz/authz-entity.ts` is stale.                             |

## Bootstrap

Run this once in the new repository, naming the service in kebab-case:

```sh
pnpm bootstrap acme-billing
```

It turns the template into a named, empty service:

- Names the package, the README and the OpenAPI title after the service.
- Removes the example notes feature: its domain, data, routes, schema, migration, policies, tests and wiring. Authentication stays: every route you add declares its `security`.
- Resets `authz/schema.cedarschema` to the `Role`, `User` and `Client` entities and regenerates `src/domain/authz/authz-entity.ts`.
- Rewrites this README to describe the service, keeping [Scripts](#scripts).
- Removes itself: the `bootstrap` script and `scripts/bootstrap.ts`.

It leaves `.git` alone and commits nothing. Review the changes with `git status`, then commit them. It refuses to run again once the notes feature is gone.
