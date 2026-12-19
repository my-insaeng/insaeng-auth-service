import type { DeclaredRegistryRepo } from "../../../src/domain/registry/declared-registry-repo.js";
import {
  refusedClientChange,
  type App,
  type Client,
  type DeclaredApp,
  type DeclaredClient,
  type SyncStatus,
} from "../../../src/domain/registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../../src/domain/registry/registry-store-repo.js";

export function aDeclaredApp(
  overrides: Partial<DeclaredApp> = {},
): DeclaredApp {
  return {
    name: "notes",
    host: "notes.apps.jaewonyang.com",
    displayName: "Notes",
    roles: [{ name: "reader", description: "Reads notes" }],
    ...overrides,
  };
}

export function aDeclaredClient(
  overrides: Partial<DeclaredClient> = {},
): DeclaredClient {
  return {
    name: "insaeng-cli",
    type: "public",
    redirectUris: ["http://127.0.0.1:8765/callback"],
    grantTypes: ["authorization_code"],
    apps: ["notes"],
    jwks: [],
    grants: [],
    ...overrides,
  };
}

export function anApp(overrides: Partial<App> = {}): App {
  return {
    identity: "https://notes.apps.jaewonyang.com",
    name: "notes",
    displayName: "Notes",
    roles: [{ name: "reader", description: "Reads notes" }],
    enabled: true,
    ...overrides,
  };
}

export function aClient(overrides: Partial<Client> = {}): Client {
  return {
    id: "insaeng-cli",
    type: "public",
    redirectUris: ["http://127.0.0.1:8765/callback"],
    grantTypes: ["authorization_code"],
    apps: ["https://notes.apps.jaewonyang.com"],
    jwks: [],
    grants: [],
    enabled: true,
    ...overrides,
  };
}

export function aServiceClient(overrides: Partial<Client> = {}): Client {
  return aClient({
    id: "notes-service",
    type: "service",
    redirectUris: [],
    grantTypes: [],
    apps: [],
    jwks: [{ kty: "OKP", kid: "key-1", crv: "Ed25519", x: "abc" }],
    grants: [{ app: "https://notes.apps.jaewonyang.com", roles: ["reader"] }],
    ...overrides,
  });
}

export class FakeDeclaredRegistryRepo implements DeclaredRegistryRepo {
  readonly appStatuses = new Map<string, SyncStatus>();
  readonly clientStatuses = new Map<string, SyncStatus>();

  constructor(
    readonly apps: DeclaredApp[] = [],
    readonly clients: DeclaredClient[] = [],
  ) {}

  listApps(): Promise<DeclaredApp[]> {
    return Promise.resolve([...this.apps]);
  }

  listClients(): Promise<DeclaredClient[]> {
    return Promise.resolve([...this.clients]);
  }

  writeAppStatus(name: string, status: SyncStatus): Promise<void> {
    if (this.apps.some((app) => app.name === name)) {
      this.appStatuses.set(name, status);
    }
    return Promise.resolve();
  }

  writeClientStatus(name: string, status: SyncStatus): Promise<void> {
    if (this.clients.some((client) => client.name === name)) {
      this.clientStatuses.set(name, status);
    }
    return Promise.resolve();
  }
}

export class FakeRegistryStoreRepo implements RegistryStoreRepo {
  readonly apps = new Map<string, App>();
  readonly clients = new Map<string, Client>();

  constructor(seed: { apps?: App[]; clients?: Client[] } = {}) {
    for (const app of seed.apps ?? []) {
      this.apps.set(app.identity, app);
    }
    for (const client of seed.clients ?? []) {
      this.clients.set(client.id, client);
    }
  }

  listApps(): Promise<App[]> {
    return Promise.resolve([...this.apps.values()]);
  }

  listClients(): Promise<Client[]> {
    return Promise.resolve([...this.clients.values()]);
  }

  upsertApp(app: App): Promise<void> {
    this.apps.set(app.identity, app);
    return Promise.resolve();
  }

  upsertClient(client: Client): Promise<void> {
    const stored = this.clients.get(client.id);
    const refusal =
      stored === undefined ? null : refusedClientChange(stored, client);
    if (refusal !== null) {
      return Promise.reject(refusal);
    }
    this.clients.set(client.id, client);
    return Promise.resolve();
  }

  disableApp(identity: string): Promise<void> {
    const app = this.apps.get(identity);
    if (app !== undefined) {
      this.apps.set(identity, { ...app, enabled: false });
    }
    return Promise.resolve();
  }

  disableClient(id: string): Promise<void> {
    const client = this.clients.get(id);
    if (client !== undefined) {
      this.clients.set(id, { ...client, enabled: false });
    }
    return Promise.resolve();
  }
}
