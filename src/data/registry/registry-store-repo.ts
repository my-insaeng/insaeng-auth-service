import { z } from "zod";
import type { App, AppRole } from "../../domain/registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../domain/registry/registry-store-repo.js";
import type {
  BetterAuthOAuthResource,
  BetterAuthOAuthResourceChanges,
  BetterAuthSource,
} from "../sources/better-auth/better-auth-source.js";
import type { AppRolesRepo } from "./app-roles-repo.js";

const appAccessTokenSeconds = 5 * 60;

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
    private readonly appRoles: AppRolesRepo,
  ) {}

  async listApps(): Promise<App[]> {
    const [resources, rolesByApp] = await Promise.all([
      this.betterAuth.listOAuthResources(),
      this.appRoles.listAll(),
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
    await this.appRoles.replaceForApp(app.identity, app.roles);
  }

  async disableApp(identity: string): Promise<void> {
    if ((await this.betterAuth.findOAuthResource(identity)) !== null) {
      await this.betterAuth.updateOAuthResource(identity, { disabled: true });
    }
  }
}
