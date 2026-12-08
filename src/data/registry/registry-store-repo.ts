import { z } from "zod";
import {
  ClientChangeRefused,
  refusedClientChange,
  type App,
  type AppRole,
  type Client,
  type ClientType,
  type GrantType,
} from "../../domain/registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../domain/registry/registry-store-repo.js";
import type {
  BetterAuthOAuthClientUpdate,
  BetterAuthOAuthResource,
  BetterAuthOAuthResourceChanges,
  BetterAuthRegistryOAuthClient,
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

const serviceAuthMethod = "private_key_jwt";
const publicScopes = "openid profile email offline_access";
const serviceScope = "service";

const grantTypeSchema = z.enum([
  "authorization_code",
  "refresh_token",
  "urn:ietf:params:oauth:grant-type:device_code",
]);

const stringList = z.array(z.string()).catch([]);

const clientMetadata = z
  .object({
    apps: stringList,
    grants: z
      .array(z.object({ app: z.string(), roles: z.array(z.string()) }))
      .catch([]),
  })
  .catch({ apps: [], grants: [] });

const storedJwks = z
  .string()
  .transform((jwks): unknown => JSON.parse(jwks))
  .pipe(
    z.object({
      keys: z.array(z.looseObject({ kty: z.string() })),
    }),
  )
  .catch({ keys: [] });

function typeOf(provided: { tokenEndpointAuthMethod?: string | null }) {
  return provided.tokenEndpointAuthMethod === serviceAuthMethod
    ? "service"
    : "public";
}

function toClient(provided: BetterAuthRegistryOAuthClient): Client {
  const type: ClientType = typeOf(provided);
  const { apps, grants } = clientMetadata.parse(provided.metadata);
  return {
    id: provided.clientId,
    type,
    redirectUris: stringList.parse(provided.redirectUris),
    grantTypes: stringList
      .parse(provided.grantTypes)
      .filter(
        (grantType): grantType is GrantType =>
          grantTypeSchema.safeParse(grantType).success,
      ),
    apps,
    jwks: type === "service" ? storedJwks.parse(provided.jwks).keys : [],
    grants,
    enabled: provided.disabled !== true,
  };
}

function providerGrantTypes(client: Client): string[] {
  return client.type === "service"
    ? ["client_credentials", ...client.grantTypes]
    : [...client.grantTypes];
}

function toUpdate(client: Client) {
  const grantTypes = providerGrantTypes(client);
  return {
    application_type: client.type === "service" ? "web" : "native",
    ...(client.redirectUris.length > 0 && {
      redirect_uris: [...client.redirectUris],
    }),
    grant_types: grantTypes,
    response_types: grantTypes.includes("authorization_code") ? ["code"] : [],
    scope: client.type === "service" ? serviceScope : publicScopes,
    client_credentials_scopes: client.type === "service" ? [serviceScope] : [],
    skip_consent: true,
    metadata: { apps: client.apps, grants: client.grants },
  } satisfies BetterAuthOAuthClientUpdate;
}

function linkedApps(client: Client): string[] {
  return [
    ...new Set([...client.apps, ...client.grants.map((grant) => grant.app)]),
  ];
}

export class ProviderRegistryStoreRepo implements RegistryStoreRepo {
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

  async listClients(): Promise<Client[]> {
    const provided = await this.betterAuth.listRegistryOAuthClients();
    return provided
      .map(toClient)
      .sort((left, right) => left.id.localeCompare(right.id));
  }

  async upsertClient(client: Client): Promise<void> {
    this.refuseJwksTheProviderRejects(client);
    const [existing] = await this.betterAuth.findOAuthClients([client.id]);
    if (existing === undefined) {
      await this.createClient(client);
    } else {
      const refusal = refusedClientChange(toClient(existing), client);
      if (refusal !== null) {
        throw refusal;
      }
      await this.betterAuth.updateOAuthClient(client.id, {
        ...toUpdate(client),
        disabled: !client.enabled,
      });
      if (client.type === "service") {
        await this.betterAuth.replaceClientJwks(client.id, {
          keys: [...client.jwks],
        });
      }
    }
    await this.syncLinks(client);
  }

  async disableClient(id: string): Promise<void> {
    const [existing] = await this.betterAuth.findOAuthClients([id]);
    if (existing !== undefined) {
      await this.betterAuth.updateOAuthClient(id, { disabled: true });
    }
  }

  private refuseJwksTheProviderRejects(client: Client): void {
    if (client.type !== "service") {
      return;
    }
    const refusal = this.betterAuth.clientJwksRefusal({
      keys: [...client.jwks],
    });
    if (refusal !== null) {
      throw new ClientChangeRefused(
        client.id,
        "InvalidJwks",
        `Client ${client.id} declares keys the provider refuses: ${refusal}`,
      );
    }
  }

  private async createClient(client: Client): Promise<void> {
    await this.betterAuth.createOAuthClient(client.id, {
      ...toUpdate(client),
      token_endpoint_auth_method:
        client.type === "service" ? serviceAuthMethod : "none",
      ...(client.type === "service" && { jwks: { keys: [...client.jwks] } }),
    });
    if (!client.enabled) {
      await this.disableClient(client.id);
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

  private async syncLinks(client: Client): Promise<void> {
    const wanted = linkedApps(client);
    const linked = await this.betterAuth.listClientResources(client.id);
    for (const identity of wanted.filter((app) => !linked.includes(app))) {
      await this.betterAuth.linkClientResource(client.id, identity);
    }
    for (const identity of linked.filter((app) => !wanted.includes(app))) {
      await this.betterAuth.unlinkClientResource(client.id, identity);
    }
  }
}
