import type {
  DeclaredApp,
  DeclaredClient,
  SyncStatus,
} from "./registry-entity.js";

export interface DeclaredRegistryRepo {
  listApps(): Promise<DeclaredApp[]>;
  listClients(): Promise<DeclaredClient[]>;
  writeAppStatus(name: string, status: SyncStatus): Promise<void>;
  writeClientStatus(name: string, status: SyncStatus): Promise<void>;
}
