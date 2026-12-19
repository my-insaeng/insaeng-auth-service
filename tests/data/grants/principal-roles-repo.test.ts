import { describe, expect, it } from "vitest";
import { PostgresGrantsRepo } from "../../../src/data/grants/grants-repo.js";
import { PostgresPrincipalRolesSource } from "../../../src/data/sources/db/principal-roles-source.js";
import { PostgresPrincipalRolesRepo } from "../../../src/data/grants/principal-roles-repo.js";
import { ProviderRegistryStoreRepo } from "../../../src/data/registry/registry-store-repo.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
import {
  grantsOfClient,
  userSubjectGrant,
} from "../../../src/domain/grants/grant-entity.js";
import { ListInertGrantsUseCaseImpl } from "../../../src/domain/grants/use-cases/list-inert-grants-use-case.js";
import {
  migratedBetterAuthSource,
  migratedPool,
} from "../../support/better-auth-flow.js";
import type { PrincipalRolesWorld } from "../../support/grants/fake-principal-roles-repo.js";
import {
  backup,
  describePrincipalRolesRepoContract,
  world,
} from "../../support/grants/principal-roles-repo-contract.js";

const pool = await migratedPool();
const db = new PostgresDbSource({ pool });
const registry = new ProviderRegistryStoreRepo(
  await migratedBetterAuthSource(pool),
  db,
);
const grants = new PostgresGrantsRepo(db);
const repo = new PostgresPrincipalRolesRepo(
  new PostgresPrincipalRolesSource(db),
);

async function seed({
  users = [],
  apps = [],
  clients = [],
  grants: userGrants = [],
}: PrincipalRolesWorld): Promise<void> {
  await pool.query(
    `TRUNCATE "oauthResource", "oauthClient", app_role, "grant" CASCADE`,
  );
  await pool.query(`DELETE FROM "user" WHERE email LIKE '%@example.com'`);
  for (const user of users) {
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", banned, "banExpires")
       VALUES ($1, $2, $3, true, $4, $5)`,
      [user.id, user.name, user.email, user.banned, user.banExpires],
    );
  }
  for (const app of apps) {
    await registry.upsertApp(app);
  }
  for (const client of clients) {
    await registry.upsertClient(client);
  }
  for (const grant of userGrants) {
    await grants.add(grant);
  }
}

describePrincipalRolesRepoContract(
  "PostgresPrincipalRolesRepo",
  async (seeded) => {
    await seed(seeded);
    return repo;
  },
);

describe("PostgresPrincipalRolesRepo", () => {
  it("leaves out exactly the grants ListInertGrants reports as inert", async () => {
    await seed(world);
    const { apps } = await new ListInertGrantsUseCaseImpl(
      grants,
      registry,
    ).execute();
    const inert = apps.flatMap((app) => app.grants);

    for (const grant of [
      ...(world.grants ?? []).map(userSubjectGrant),
      ...grantsOfClient(backup),
    ]) {
      const found = await repo.rolesFor(grant);
      const isInert = inert.some(
        ({ subject, app, role }) =>
          subject.kind === grant.subject.kind &&
          subject.id === grant.subject.id &&
          app === grant.app &&
          role === grant.role,
      );

      expect(found?.roles.includes(grant.role)).toBe(!isInert);
    }
  });
});
