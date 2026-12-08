import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  appRegistryResource,
  type Action,
  type AppRegistryResource,
} from "../../authz/authz-entity.js";
import type {
  InertAppGrants,
  ListInertGrantsUseCase,
} from "../../grants/use-cases/list-inert-grants-use-case.js";
import type { App, Client, SyncStatus } from "../registry-entity.js";
import type { RegistryStatusRepo } from "../registry-status-repo.js";
import type { RegistryStoreRepo } from "../registry-store-repo.js";

export interface ReadRegistryStatusInput {
  caller: Principal;
}

export interface AppStatus {
  readonly app: App;
  readonly status?: SyncStatus;
}

export interface ClientStatus {
  readonly client: Client;
  readonly status?: SyncStatus;
}

export interface ReadRegistryStatusOutput {
  lastSyncedAt?: Date;
  apps: AppStatus[];
  clients: ClientStatus[];
  inertGrants: InertAppGrants[];
}

export interface ReadRegistryStatusUseCase {
  execute(input: ReadRegistryStatusInput): Promise<ReadRegistryStatusOutput>;
}

function withStatus<Entry extends object>(
  entry: Entry,
  status: SyncStatus | undefined,
): Entry & { status?: SyncStatus } {
  return status === undefined ? entry : { ...entry, status };
}

export class ReadRegistryStatusUseCaseImpl implements ReadRegistryStatusUseCase {
  constructor(
    private readonly store: RegistryStoreRepo,
    private readonly statuses: RegistryStatusRepo,
    private readonly listInertGrants: ListInertGrantsUseCase,
    private readonly assertCan: AssertCanUseCase<Action, AppRegistryResource>,
  ) {}

  async execute({
    caller,
  }: ReadRegistryStatusInput): Promise<ReadRegistryStatusOutput> {
    await this.assertCan.execute({
      principal: caller,
      action: "registry:read",
      resource: appRegistryResource(),
    });
    const [apps, clients, latestRun, inert] = await Promise.all([
      this.store.listApps(),
      this.store.listClients(),
      this.statuses.readLatest(),
      this.listInertGrants.execute(),
    ]);
    return {
      ...(latestRun === undefined ? {} : { lastSyncedAt: latestRun.ranAt }),
      apps: apps.map((app) =>
        withStatus({ app }, latestRun?.apps.get(app.name)),
      ),
      clients: clients.map((client) =>
        withStatus({ client }, latestRun?.clients.get(client.id)),
      ),
      inertGrants: inert.apps,
    };
  }
}
