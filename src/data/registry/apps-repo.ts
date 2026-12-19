import type { AppsRepo } from "../../domain/registry/apps-repo.js";
import type { App } from "../../domain/registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../domain/registry/registry-store-repo.js";

export class SnapshotAppsRepo implements AppsRepo {
  private apps: readonly App[] = [];

  constructor(private readonly store: RegistryStoreRepo) {}

  async load(): Promise<void> {
    this.apps = await this.store.listApps();
  }

  listApps(): Promise<App[]> {
    return Promise.resolve([...this.apps]);
  }
}
