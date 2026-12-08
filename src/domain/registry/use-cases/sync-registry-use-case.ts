import { isDeepStrictEqual } from "node:util";
import type { DeclaredRegistryRepo } from "../declared-registry-repo.js";
import {
  appIdentity,
  type App,
  type DeclaredApp,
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

export class SyncRegistryUseCaseImpl implements SyncRegistryUseCase {
  constructor(
    private readonly declared: DeclaredRegistryRepo,
    private readonly store: RegistryStoreRepo,
  ) {}

  async execute(): Promise<SyncRegistryOutput> {
    const [declaredApps, storedApps] = await Promise.all([
      this.declared.listApps(),
      this.store.listApps(),
    ]);
    const apps = await this.syncApps(declaredApps, storedApps);
    return { apps, clients: new Map() };
  }

  private async syncApps(
    declaredApps: DeclaredApp[],
    storedApps: App[],
  ): Promise<Map<string, SyncStatus>> {
    const storedByIdentity = new Map(
      storedApps.map((app) => [app.identity, app]),
    );
    const hasDuplicateName = isDuplicated(declaredApps, (app) => app.name);
    const hasDuplicateHost = isDuplicated(declaredApps, (app) =>
      appIdentity(app.host),
    );
    const statuses = new Map<string, SyncStatus>();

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
    }

    const declaredIdentities = new Set(
      declaredApps.map((app) => appIdentity(app.host)),
    );
    for (const storedApp of storedApps) {
      if (storedApp.enabled && !declaredIdentities.has(storedApp.identity)) {
        await this.store.disableApp(storedApp.identity);
      }
    }
    return statuses;
  }
}
