import type { DeclaredRegistryRepo } from "../declared-registry-repo.js";
import type { RegistryStatusRepo } from "../registry-status-repo.js";
import type { SyncRegistryUseCase } from "./sync-registry-use-case.js";

export interface RunRegistrySyncUseCase {
  execute(): Promise<void>;
}

export class RunRegistrySyncUseCaseImpl implements RunRegistrySyncUseCase {
  constructor(
    private readonly syncRegistry: SyncRegistryUseCase,
    private readonly declared: DeclaredRegistryRepo,
    private readonly statuses: RegistryStatusRepo,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<void> {
    const output = await this.syncRegistry.execute();
    await this.statuses.saveLatest({ ranAt: this.now(), ...output });
    for (const [name, status] of output.apps) {
      await this.declared.writeAppStatus(name, status);
    }
    for (const [name, status] of output.clients) {
      await this.declared.writeClientStatus(name, status);
    }
  }
}
