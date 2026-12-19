import { isDeepStrictEqual } from "node:util";
import type { DeclaredRegistryRepo } from "../declared-registry-repo.js";
import {
  appIdentity,
  RegistryEntryRefused,
  type App,
  type Client,
  type DeclaredApp,
  type DeclaredClient,
} from "../registry-entity.js";
import type { RegistryStoreRepo } from "../registry-store-repo.js";

export interface SyncCounts {
  synced: number;
  disabled: number;
}

export interface SyncRegistryOutput {
  apps: SyncCounts;
  clients: SyncCounts;
}

export interface SyncRegistryUseCase {
  execute(): Promise<SyncRegistryOutput>;
}

async function storeOrRefuse(
  kind: "app" | "client",
  name: string,
  write: () => Promise<void>,
): Promise<void> {
  try {
    await write();
  } catch (error) {
    throw new RegistryEntryRefused(kind, name, error);
  }
}

export class SyncRegistryUseCaseImpl implements SyncRegistryUseCase {
  constructor(
    private readonly declared: DeclaredRegistryRepo,
    private readonly store: RegistryStoreRepo,
  ) {}

  async execute(): Promise<SyncRegistryOutput> {
    const [declaredApps, declaredClients, storedApps, storedClients] =
      await Promise.all([
        this.declared.listApps(),
        this.declared.listClients(),
        this.store.listApps(),
        this.store.listClients(),
      ]);
    const identities = new Map(
      declaredApps.map((app) => [app.name, appIdentity(app.host)]),
    );
    return {
      apps: await this.syncApps(declaredApps, storedApps, identities),
      clients: await this.syncClients(
        declaredClients,
        storedClients,
        identities,
      ),
    };
  }

  private async syncApps(
    declaredApps: DeclaredApp[],
    storedApps: App[],
    identities: ReadonlyMap<string, string>,
  ): Promise<SyncCounts> {
    const storedByIdentity = new Map(
      storedApps.map((app) => [app.identity, app]),
    );
    for (const declaredApp of declaredApps) {
      const app: App = {
        identity: appIdentity(declaredApp.host),
        name: declaredApp.name,
        displayName: declaredApp.displayName,
        roles: declaredApp.roles,
        enabled: true,
      };
      if (!isDeepStrictEqual(storedByIdentity.get(app.identity), app)) {
        await storeOrRefuse("app", app.name, () => this.store.upsertApp(app));
      }
    }

    const declaredIdentities = new Set(identities.values());
    const undeclared = storedApps.filter(
      (app) => app.enabled && !declaredIdentities.has(app.identity),
    );
    for (const app of undeclared) {
      await this.store.disableApp(app.identity);
    }
    return { synced: declaredApps.length, disabled: undeclared.length };
  }

  private async syncClients(
    declaredClients: DeclaredClient[],
    storedClients: Client[],
    identities: ReadonlyMap<string, string>,
  ): Promise<SyncCounts> {
    const storedById = new Map(
      storedClients.map((client) => [client.id, client]),
    );
    const identityOf = (name: string) => identities.get(name) ?? name;
    for (const declaredClient of declaredClients) {
      const client: Client = {
        id: declaredClient.name,
        type: declaredClient.type,
        redirectUris: declaredClient.redirectUris,
        grantTypes: declaredClient.grantTypes,
        apps: declaredClient.apps.map(identityOf),
        jwks: declaredClient.jwks,
        grants: declaredClient.grants.map((grant) => ({
          app: identityOf(grant.app),
          roles: grant.roles,
        })),
        enabled: true,
      };
      if (!isDeepStrictEqual(storedById.get(client.id), client)) {
        await storeOrRefuse("client", client.id, () =>
          this.store.upsertClient(client),
        );
      }
    }

    const declaredNames = new Set(declaredClients.map((client) => client.name));
    const undeclared = storedClients.filter(
      (client) => client.enabled && !declaredNames.has(client.id),
    );
    for (const client of undeclared) {
      await this.store.disableClient(client.id);
    }
    return { synced: declaredClients.length, disabled: undeclared.length };
  }
}
