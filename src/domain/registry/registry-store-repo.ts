import type { App, Client } from "./registry-entity.js";

export interface RegistryStoreRepo {
  listApps(): Promise<App[]>;
  listClients(): Promise<Client[]>;
  upsertApp(app: App): Promise<void>;
  upsertClient(client: Client): Promise<void>;
  disableApp(identity: string): Promise<void>;
  disableClient(id: string): Promise<void>;
}
