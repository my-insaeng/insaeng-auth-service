import type { RegistryStoreRepo } from "../../registry/registry-store-repo.js";
import { appDefinesRole, grantsOfClient, type Grant } from "../grant-entity.js";
import type { GrantsRepo } from "../grants-repo.js";

export interface InertAppGrants {
  readonly app: string;
  readonly grants: readonly Grant[];
}

export interface ListInertGrantsOutput {
  apps: InertAppGrants[];
}

export interface ListInertGrantsUseCase {
  execute(): Promise<ListInertGrantsOutput>;
}

export class ListInertGrantsUseCaseImpl implements ListInertGrantsUseCase {
  constructor(
    private readonly grants: GrantsRepo,
    private readonly registry: RegistryStoreRepo,
  ) {}

  async execute(): Promise<ListInertGrantsOutput> {
    const [apps, clients, userGrants] = await Promise.all([
      this.registry.listApps(),
      this.registry.listClients(),
      this.grants.listAll(),
    ]);
    const appsByIdentity = new Map(apps.map((app) => [app.identity, app]));
    const clientGrants = clients
      .filter((client) => client.enabled)
      .flatMap(grantsOfClient);
    const inertByApp = new Map<string, Grant[]>();
    for (const grant of [...userGrants, ...clientGrants]) {
      const app = appsByIdentity.get(grant.app);
      if (app !== undefined && appDefinesRole(app, grant.role)) {
        continue;
      }
      inertByApp.set(grant.app, [...(inertByApp.get(grant.app) ?? []), grant]);
    }
    return {
      apps: [...inertByApp].map(([app, grants]) => ({ app, grants })),
    };
  }
}
