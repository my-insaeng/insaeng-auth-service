import type { RegistrySyncRun } from "./registry-entity.js";

export interface RegistryStatusRepo {
  saveLatest(run: RegistrySyncRun): Promise<void>;
  readLatest(): Promise<RegistrySyncRun | undefined>;
}
