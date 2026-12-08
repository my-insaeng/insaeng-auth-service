import { z } from "zod";
import type { App, AppRole } from "../../domain/registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../domain/registry/registry-store-repo.js";
import type {
  BetterAuthOAuthResource,
  BetterAuthOAuthResourceChanges,
  BetterAuthSource,
} from "../sources/better-auth/better-auth-source.js";
import type { DbSource } from "../sources/db/db-source.js";

const appAccessTokenSeconds = 5 * 60;

const appRoleRow = z.object({
  app_identity: z.string(),
  name: z.string(),
  description: z.string(),
});

const noRows = z.never();

const appMetadata = z
  .object({
    displayName: z.string().catch(""),
    roleOrder: z.array(z.string()).catch([]),
  })
  .catch({ displayName: "", roleOrder: [] });

function inDeclaredOrder(
  roles: readonly AppRole[],
  roleOrder: readonly string[],
): AppRole[] {
  const positionOf = (role: AppRole) => {
    const position = roleOrder.indexOf(role.name);
    return position === -1 ? roleOrder.length : position;
  };
  return [...roles].sort((left, right) => positionOf(left) - positionOf(right));
}

function toApp(
  resource: BetterAuthOAuthResource,
  roles: readonly AppRole[],
): App {
  const { displayName, roleOrder } = appMetadata.parse(resource.metadata);
  return {
    identity: resource.identifier,
    name: resource.name,
    displayName,
    roles: inDeclaredOrder(roles, roleOrder),
    enabled: resource.disabled !== true,
  };
}

function toResourceChanges(app: App): BetterAuthOAuthResourceChanges {
  return {
    name: app.name,
    accessTokenTtl: appAccessTokenSeconds,
    disabled: !app.enabled,
    metadata: {
      displayName: app.displayName,
      roleOrder: app.roles.map((role) => role.name),
    },
  };
}

export class ProviderRegistryStoreRepo implements Pick<
  RegistryStoreRepo,
  "listApps" | "upsertApp" | "disableApp"
> {
  constructor(
    private readonly betterAuth: BetterAuthSource,
    private readonly db: DbSource,
  ) {}

  async listApps(): Promise<App[]> {
    const [resources, rolesByApp] = await Promise.all([
      this.betterAuth.listOAuthResources(),
      this.listRolesByApp(),
    ]);
    return resources
      .map((resource) =>
        toApp(resource, rolesByApp.get(resource.identifier) ?? []),
      )
      .sort((left, right) => left.identity.localeCompare(right.identity));
  }

  async upsertApp(app: App): Promise<void> {
    const changes = toResourceChanges(app);
    if ((await this.betterAuth.findOAuthResource(app.identity)) === null) {
      await this.betterAuth.createOAuthResource(app.identity, changes);
    } else {
      await this.betterAuth.updateOAuthResource(app.identity, changes);
    }
    await this.replaceRoles(app.identity, app.roles);
  }

  async disableApp(identity: string): Promise<void> {
    if ((await this.betterAuth.findOAuthResource(identity)) !== null) {
      await this.betterAuth.updateOAuthResource(identity, { disabled: true });
    }
  }

  private async listRolesByApp(): Promise<Map<string, AppRole[]>> {
    const rows = await this.db.query(
      `SELECT app_identity, name, description
       FROM app_role
       ORDER BY app_identity, name`,
      [],
      appRoleRow,
    );
    const rolesByApp = new Map<string, AppRole[]>();
    for (const row of rows) {
      const roles = rolesByApp.get(row.app_identity) ?? [];
      roles.push({ name: row.name, description: row.description });
      rolesByApp.set(row.app_identity, roles);
    }
    return rolesByApp;
  }

  private async replaceRoles(
    appIdentity: string,
    roles: readonly AppRole[],
  ): Promise<void> {
    await this.db.query(
      `WITH removed AS (
         DELETE FROM app_role
         WHERE app_identity = $1 AND name <> ALL ($2::text[])
       )
       INSERT INTO app_role (app_identity, name, description)
       SELECT $1, incoming.name, incoming.description
       FROM unnest($2::text[], $3::text[]) AS incoming (name, description)
       ON CONFLICT (app_identity, name)
       DO UPDATE SET description = EXCLUDED.description
       WHERE app_role.description IS DISTINCT FROM EXCLUDED.description`,
      [
        appIdentity,
        roles.map((role) => role.name),
        roles.map((role) => role.description),
      ],
      noRows,
    );
  }
}
