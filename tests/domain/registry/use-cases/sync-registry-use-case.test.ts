import { describe, expect, it } from "vitest";
import type {
  App,
  Client,
} from "../../../../src/domain/registry/registry-entity.js";
import { SyncRegistryUseCaseImpl } from "../../../../src/domain/registry/use-cases/sync-registry-use-case.js";
import {
  aClient,
  aDeclaredApp,
  aDeclaredClient,
  anApp,
  FakeDeclaredRegistryRepo,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";

function synced(apps: number, clients: number, disabled = 0) {
  return {
    apps: { synced: apps, disabled },
    clients: { synced: clients, disabled },
  };
}

class RecordingRegistryStoreRepo extends FakeRegistryStoreRepo {
  readonly writes: string[] = [];

  override upsertApp(app: App): Promise<void> {
    this.writes.push(`upsertApp ${app.identity}`);
    return super.upsertApp(app);
  }

  override upsertClient(client: Client): Promise<void> {
    this.writes.push(`upsertClient ${client.id}`);
    return super.upsertClient(client);
  }

  override disableApp(identity: string): Promise<void> {
    this.writes.push(`disableApp ${identity}`);
    return super.disableApp(identity);
  }

  override disableClient(id: string): Promise<void> {
    this.writes.push(`disableClient ${id}`);
    return super.disableClient(id);
  }
}

function setUp(
  declared: ConstructorParameters<typeof FakeDeclaredRegistryRepo> = [],
  stored: ConstructorParameters<typeof FakeRegistryStoreRepo>[0] = {},
  store = new RecordingRegistryStoreRepo(stored),
) {
  const sync = new SyncRegistryUseCaseImpl(
    new FakeDeclaredRegistryRepo(...declared),
    store,
  );
  return { store, sync };
}

describe("SyncRegistryUseCaseImpl", () => {
  it("creates declared apps and clients with app names resolved to identities", async () => {
    const { store, sync } = setUp([
      [aDeclaredApp()],
      [
        aDeclaredClient({
          type: "service",
          jwks: [{ kty: "OKP", kid: "1" }],
          grants: [{ app: "notes", roles: ["reader"] }],
        }),
      ],
    ]);

    await expect(sync.execute()).resolves.toEqual(synced(1, 1));
    expect([...store.apps.values()]).toEqual([anApp()]);
    expect([...store.clients.values()]).toEqual([
      aClient({
        type: "service",
        jwks: [{ kty: "OKP", kid: "1" }],
        grants: [
          { app: "https://notes.apps.jaewonyang.com", roles: ["reader"] },
        ],
      }),
    ]);
  });

  it("updates stored entries that differ from what is declared", async () => {
    const { store, sync } = setUp(
      [
        [aDeclaredApp({ displayName: "My Notes" })],
        [aDeclaredClient({ redirectUris: ["insaeng://callback"] })],
      ],
      { apps: [anApp()], clients: [aClient()] },
    );

    await sync.execute();

    expect(store.apps.get(anApp().identity)?.displayName).toBe("My Notes");
    expect(store.clients.get("insaeng-cli")?.redirectUris).toEqual([
      "insaeng://callback",
    ]);
  });

  it("writes nothing for unchanged entries", async () => {
    const { store, sync } = setUp([[aDeclaredApp()], [aDeclaredClient()]], {
      apps: [anApp()],
      clients: [aClient()],
    });

    await expect(sync.execute()).resolves.toEqual(synced(1, 1));
    expect(store.writes).toEqual([]);
  });

  it("disables stored entries that are no longer declared", async () => {
    const { store, sync } = setUp([], {
      apps: [anApp()],
      clients: [aClient()],
    });

    await expect(sync.execute()).resolves.toEqual(synced(0, 0, 1));
    expect(store.apps.get(anApp().identity)?.enabled).toBe(false);
    expect(store.clients.get("insaeng-cli")?.enabled).toBe(false);
  });

  it("leaves already disabled entries alone", async () => {
    const { store, sync } = setUp([], {
      apps: [anApp({ enabled: false })],
      clients: [aClient({ enabled: false })],
    });

    await sync.execute();

    expect(store.writes).toEqual([]);
  });

  it("re-enables a disabled entry that is declared again", async () => {
    const { store, sync } = setUp([[aDeclaredApp()], [aDeclaredClient()]], {
      apps: [anApp({ enabled: false })],
      clients: [aClient({ enabled: false })],
    });

    await sync.execute();

    expect(store.apps.get(anApp().identity)?.enabled).toBe(true);
    expect(store.clients.get("insaeng-cli")?.enabled).toBe(true);
  });

  it("disables the old identity when an app moves to a new host", async () => {
    const { store, sync } = setUp(
      [
        [aDeclaredApp({ host: "memo.apps.jaewonyang.com" })],
        [aDeclaredClient()],
      ],
      { apps: [anApp()], clients: [aClient()] },
    );

    await sync.execute();

    expect(store.apps.get(anApp().identity)?.enabled).toBe(false);
    expect(store.apps.get("https://memo.apps.jaewonyang.com")?.enabled).toBe(
      true,
    );
    expect(store.clients.get("insaeng-cli")?.apps).toEqual([
      "https://memo.apps.jaewonyang.com",
    ]);
  });

  it.each([
    [
      "ClientTypeChange",
      aDeclaredClient({ type: "service" }),
      aClient(),
      "Could not store client insaeng-cli: Client insaeng-cli cannot change from public to service in place; declare it under a new name",
    ],
    [
      "RedirectUrisRequired",
      aDeclaredClient({ redirectUris: [] }),
      aClient({ redirectUris: ["insaeng://callback"] }),
      "Could not store client insaeng-cli: Client insaeng-cli cannot clear its redirect URIs once it has any; declare at least one",
    ],
  ])(
    "stops with the reason when the store refuses a %s",
    async (_, declaredClient, storedClient, message) => {
      const { store, sync } = setUp([[aDeclaredApp()], [declaredClient]], {
        apps: [anApp()],
        clients: [storedClient],
      });

      await expect(sync.execute()).rejects.toMatchObject({
        name: "RegistryEntryRefused",
        kind: "client",
        entry: "insaeng-cli",
        message,
      });
      expect(store.clients.get("insaeng-cli")).toEqual(storedClient);
    },
  );

  it("stops with the provider's reason when it fails to store an app", async () => {
    class FailingStore extends RecordingRegistryStoreRepo {
      override upsertApp(): Promise<void> {
        return Promise.reject(new Error("resource identifier is taken"));
      }
    }
    const { store, sync } = setUp(
      [[aDeclaredApp()], [aDeclaredClient()]],
      {},
      new FailingStore(),
    );

    await expect(sync.execute()).rejects.toThrow(
      "Could not store app notes: resource identifier is taken",
    );
    expect(store.clients.size).toBe(0);
  });

  it("writes nothing on a second run", async () => {
    const { store, sync } = setUp([
      [
        aDeclaredApp(),
        aDeclaredApp({ name: "memo", host: "memo.apps.jaewonyang.com" }),
      ],
      [aDeclaredClient({ apps: ["notes", "memo"] })],
    ]);

    const firstRun = await sync.execute();
    const writesAfterFirstRun = [...store.writes];
    const secondRun = await sync.execute();

    expect(secondRun).toEqual(firstRun);
    expect(store.writes).toEqual(writesAfterFirstRun);
  });
});
