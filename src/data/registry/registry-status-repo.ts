import type { RegistrySyncRun } from "../../domain/registry/registry-entity.js";
import type { RegistryStatusRepo } from "../../domain/registry/registry-status-repo.js";

export class InMemoryRegistryStatusRepo implements RegistryStatusRepo {
  private latest: RegistrySyncRun | undefined;

  saveLatest(run: RegistrySyncRun): Promise<void> {
    this.latest = run;
    return Promise.resolve();
  }

  readLatest(): Promise<RegistrySyncRun | undefined> {
    return Promise.resolve(this.latest);
  }
}
