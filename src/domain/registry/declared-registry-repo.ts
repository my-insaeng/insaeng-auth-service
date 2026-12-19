import type { DeclaredApp, DeclaredClient } from "./registry-entity.js";

export interface DeclaredRegistryRepo {
  listApps(): Promise<DeclaredApp[]>;
  listClients(): Promise<DeclaredClient[]>;
}
