import { isDeepStrictEqual } from "node:util";
import type { ListInertGrantsUseCase } from "../../grants/use-cases/list-inert-grants-use-case.js";
import type { DeclaredRegistryRepo } from "../declared-registry-repo.js";
import {
  appIdentity,
  ClientChangeRefused,
  type App,
  type Client,
  type DeclaredApp,
  type DeclaredClient,
  type SyncStatus,
} from "../registry-entity.js";
import type { RegistryStoreRepo } from "../registry-store-repo.js";

export interface SyncRegistryOutput {
  apps: Map<string, SyncStatus>;
  clients: Map<string, SyncStatus>;
}

export interface SyncRegistryUseCase {
  execute(): Promise<SyncRegistryOutput>;
}

const ready: SyncStatus = { outcome: "ready", inertGrants: 0 };

function conflict(reason: string, message: string): SyncStatus {
  return { outcome: "conflict", reason, message, inertGrants: 0 };
}

function countBy<T>(items: readonly T[], key: (item: T) => string) {
  const counts = new Map<string, number>();
  for (const item of items) {
    counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  }
  return counts;
}

function isDuplicated<T>(
  items: readonly T[],
  key: (item: T) => string,
): (item: T) => boolean {
  const counts = countBy(items, key);
  return (item) => (counts.get(key(item)) ?? 0) > 1;
}

function withInertCounts(
  statuses: ReadonlyMap<string, SyncStatus>,
  inertGrantsOf: (name: string) => number,
): Map<string, SyncStatus> {
  return new Map(
    [...statuses].map(([name, status]) => [
      name,
      { ...status, inertGrants: inertGrantsOf(name) },
    ]),
  );
}

export class SyncRegistryUseCaseImpl implements SyncRegistryUseCase {
  constructor(
    private readonly declared: DeclaredRegistryRepo,
    private readonly store: RegistryStoreRepo,
    private readonly listInertGrants: ListInertGrantsUseCase,
  ) {}

  async execute(): Promise<SyncRegistryOutput> {
    const [declaredApps, declaredClients, storedApps, storedClients] =
      await Promise.all([
        this.declared.listApps(),
        this.declared.listClients(),
        this.store.listApps(),
        this.store.listClients(),
      ]);

    const { statuses: appStatuses, identities } = await this.syncApps(
      declaredApps,
      storedApps,
    );
    const clientStatuses = await this.syncClients(
      declaredClients,
      storedClients,
      appStatuses,
      identities,
    );
    return this.countInertGrants(appStatuses, clientStatuses, identities);
  }

  private async syncApps(declaredApps: DeclaredApp[], storedApps: App[]) {
    const storedByIdentity = new Map(
      storedApps.map((app) => [app.identity, app]),
    );
    const hasDuplicateName = isDuplicated(declaredApps, (app) => app.name);
    const hasDuplicateHost = isDuplicated(declaredApps, (app) =>
      appIdentity(app.host),
    );
    const statuses = new Map<string, SyncStatus>();
    const identities = new Map<string, string>();

    for (const declaredApp of declaredApps) {
      const identity = appIdentity(declaredApp.host);
      if (hasDuplicateName(declaredApp)) {
        statuses.set(
          declaredApp.name,
          conflict(
            "DuplicateName",
            `More than one App is named ${declaredApp.name}`,
          ),
        );
        continue;
      }
      if (hasDuplicateHost(declaredApp)) {
        statuses.set(
          declaredApp.name,
          conflict(
            "DuplicateHost",
            `Another App also claims the host of ${identity}`,
          ),
        );
        continue;
      }
      const app: App = {
        identity,
        name: declaredApp.name,
        displayName: declaredApp.displayName,
        roles: declaredApp.roles,
        enabled: true,
      };
      if (!isDeepStrictEqual(storedByIdentity.get(identity), app)) {
        await this.store.upsertApp(app);
      }
      statuses.set(declaredApp.name, ready);
      identities.set(declaredApp.name, identity);
    }

    const declaredIdentities = new Set(
      declaredApps.map((app) => appIdentity(app.host)),
    );
    for (const storedApp of storedApps) {
      if (storedApp.enabled && !declaredIdentities.has(storedApp.identity)) {
        await this.store.disableApp(storedApp.identity);
      }
    }
    return { statuses, identities };
  }

  private async syncClients(
    declaredClients: DeclaredClient[],
    storedClients: Client[],
    appStatuses: ReadonlyMap<string, SyncStatus>,
    identities: ReadonlyMap<string, string>,
  ) {
    const storedById = new Map(
      storedClients.map((client) => [client.id, client]),
    );
    const hasDuplicateName = isDuplicated(
      declaredClients,
      (client) => client.name,
    );
    const statuses = new Map<string, SyncStatus>();

    for (const declaredClient of declaredClients) {
      if (hasDuplicateName(declaredClient)) {
        statuses.set(
          declaredClient.name,
          conflict(
            "DuplicateName",
            `More than one Client is named ${declaredClient.name}`,
          ),
        );
        continue;
      }
      const linkedApps = [
        ...new Set([
          ...declaredClient.apps,
          ...declaredClient.grants.map((grant) => grant.app),
        ]),
      ];
      const unknownApps = linkedApps.filter((name) => !appStatuses.has(name));
      if (unknownApps.length > 0) {
        statuses.set(
          declaredClient.name,
          conflict("UnknownApp", `No App is named ${unknownApps.join(", ")}`),
        );
        continue;
      }
      const conflictedApps = linkedApps.filter((name) => !identities.has(name));
      if (conflictedApps.length > 0) {
        statuses.set(
          declaredClient.name,
          conflict(
            "ConflictedApp",
            `These Apps have conflicts: ${conflictedApps.join(", ")}`,
          ),
        );
        continue;
      }
      const identityOf = (name: string) => identities.get(name) ?? name;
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
        try {
          await this.store.upsertClient(client);
        } catch (error) {
          if (!(error instanceof ClientChangeRefused)) {
            throw error;
          }
          statuses.set(
            declaredClient.name,
            conflict(error.reason, error.message),
          );
          continue;
        }
      }
      statuses.set(declaredClient.name, ready);
    }

    const declaredNames = new Set(declaredClients.map((client) => client.name));
    for (const storedClient of storedClients) {
      if (storedClient.enabled && !declaredNames.has(storedClient.id)) {
        await this.store.disableClient(storedClient.id);
      }
    }
    return statuses;
  }

  private async countInertGrants(
    appStatuses: ReadonlyMap<string, SyncStatus>,
    clientStatuses: ReadonlyMap<string, SyncStatus>,
    identities: ReadonlyMap<string, string>,
  ): Promise<SyncRegistryOutput> {
    const inert = await this.listInertGrants.execute();
    const inertByApp = new Map(
      inert.apps.map(({ app, grants }) => [app, grants.length]),
    );
    const inertByClient = countBy(
      inert.apps
        .flatMap(({ grants }) => grants)
        .filter((grant) => grant.subject.kind === "client"),
      (grant) => grant.subject.id,
    );
    return {
      apps: withInertCounts(appStatuses, (name) => {
        const identity = identities.get(name);
        return identity === undefined ? 0 : (inertByApp.get(identity) ?? 0);
      }),
      clients: withInertCounts(
        clientStatuses,
        (name) => inertByClient.get(name) ?? 0,
      ),
    };
  }
}
