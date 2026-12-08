import { describe, expect, it } from "vitest";
import type {
  App,
  Client,
  SyncStatus,
} from "../../../../src/domain/registry/registry-entity.js";
import { ListInertGrantsUseCaseImpl } from "../../../../src/domain/grants/use-cases/list-inert-grants-use-case.js";
import { SyncRegistryUseCaseImpl } from "../../../../src/domain/registry/use-cases/sync-registry-use-case.js";
import {
  aClient,
  aDeclaredApp,
  aDeclaredClient,
  anApp,
  FakeDeclaredRegistryRepo,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";

const ready = { outcome: "ready", inertGrants: 0 } as const;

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
  grants = new FakeGrantsRepo(),
) {
  const store = new RecordingRegistryStoreRepo(stored);
  const sync = new SyncRegistryUseCaseImpl(
    new FakeDeclaredRegistryRepo(...declared),
    store,
    new ListInertGrantsUseCaseImpl(grants, store),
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

    await expect(sync.execute()).resolves.toEqual({
      apps: new Map([["notes", ready]]),
      clients: new Map([["insaeng-cli", ready]]),
    });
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

  it("counts the inert grants of each app and client", async () => {
    const { sync } = setUp(
      [
        [aDeclaredApp()],
        [
          aDeclaredClient({
            grants: [{ app: "notes", roles: ["reader", "writer"] }],
          }),
        ],
      ],
      {},
      new FakeGrantsRepo(aUserGrant(), aUserGrant({ role: "editor" })),
    );

    await expect(sync.execute()).resolves.toEqual({
      apps: new Map([["notes", { outcome: "ready", inertGrants: 2 }]]),
      clients: new Map([["insaeng-cli", { outcome: "ready", inertGrants: 1 }]]),
    });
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

    await expect(sync.execute()).resolves.toEqual({
      apps: new Map([["notes", ready]]),
      clients: new Map([["insaeng-cli", ready]]),
    });
    expect(store.writes).toEqual([]);
  });

  it("disables stored entries that are no longer declared", async () => {
    const { store, sync } = setUp([], {
      apps: [anApp()],
      clients: [aClient()],
    });

    await expect(sync.execute()).resolves.toEqual({
      apps: new Map(),
      clients: new Map(),
    });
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

  it("reports both apps that claim one host and writes neither", async () => {
    const { store, sync } = setUp([
      [
        aDeclaredApp({ name: "notes" }),
        aDeclaredApp({ name: "memo", host: "Notes.apps.jaewonyang.com/" }),
      ],
    ]);

    const { apps } = await sync.execute();

    expect(apps.get("notes")).toMatchObject({
      outcome: "conflict",
      reason: "DuplicateHost",
    });
    expect(apps.get("memo")).toMatchObject({
      outcome: "conflict",
      reason: "DuplicateHost",
    });
    expect(store.writes).toEqual([]);
  });

  it("reports apps that share a name and keeps their stored entry", async () => {
    const { store, sync } = setUp(
      [[aDeclaredApp(), aDeclaredApp({ host: "memo.apps.jaewonyang.com" })]],
      { apps: [anApp()] },
    );

    const { apps } = await sync.execute();

    expect(apps).toEqual(
      new Map([
        [
          "notes",
          expect.objectContaining({
            outcome: "conflict",
            reason: "DuplicateName",
          }),
        ],
      ]),
    );
    expect(store.writes).toEqual([]);
  });

  it("reports clients that share a name and writes neither", async () => {
    const { store, sync } = setUp([
      [aDeclaredApp()],
      [aDeclaredClient(), aDeclaredClient({ type: "service" })],
    ]);

    const { clients } = await sync.execute();

    expect(clients.get("insaeng-cli")).toMatchObject({
      outcome: "conflict",
      reason: "DuplicateName",
    });
    expect(store.clients.size).toBe(0);
  });

  it("reports a client that links or grants an unknown app", async () => {
    const { store, sync } = setUp([
      [aDeclaredApp()],
      [
        aDeclaredClient({ name: "insaeng-cli", apps: ["notes", "ghost"] }),
        aDeclaredClient({
          name: "reports",
          apps: [],
          grants: [{ app: "phantom", roles: ["reader"] }],
        }),
      ],
    ]);

    const { clients } = await sync.execute();

    expect(clients.get("insaeng-cli")).toEqual({
      outcome: "conflict",
      reason: "UnknownApp",
      message: "No App is named ghost",
      inertGrants: 0,
    });
    expect(clients.get("reports")).toMatchObject({ reason: "UnknownApp" });
    expect(store.clients.size).toBe(0);
  });

  it("reports a client that links an app in conflict", async () => {
    const { store, sync } = setUp([
      [aDeclaredApp(), aDeclaredApp({ host: "memo.apps.jaewonyang.com" })],
      [aDeclaredClient()],
    ]);

    const { clients } = await sync.execute();

    expect(clients.get("insaeng-cli")).toMatchObject({
      outcome: "conflict",
      reason: "ConflictedApp",
    });
    expect(store.clients.size).toBe(0);
  });

  it("reports clients whose change the store refuses and syncs the rest", async () => {
    const callback = "com.jaewonyang.insaeng:/callback";
    const writerGrant = {
      app: "https://notes.apps.jaewonyang.com",
      roles: ["writer"],
    };
    const storedCli = aClient({ grants: [writerGrant] });
    const { store, sync } = setUp(
      [
        [aDeclaredApp()],
        [
          aDeclaredClient({
            type: "service",
            grants: [{ app: "notes", roles: ["writer"] }],
          }),
          aDeclaredClient({ name: "notes-web", redirectUris: [] }),
          aDeclaredClient({ name: "notes-ios", grantTypes: ["refresh_token"] }),
        ],
      ],
      {
        apps: [anApp()],
        clients: [
          storedCli,
          aClient({ id: "notes-web", redirectUris: [callback] }),
        ],
      },
    );

    const { clients } = await sync.execute();

    expect(clients).toEqual(
      new Map<string, SyncStatus>([
        [
          "insaeng-cli",
          {
            outcome: "conflict",
            reason: "ClientTypeChange",
            message:
              "Client insaeng-cli cannot change from public to service in place; declare it under a new name",
            inertGrants: 1,
          },
        ],
        [
          "notes-web",
          {
            outcome: "conflict",
            reason: "RedirectUrisRequired",
            message:
              "Client notes-web cannot clear its redirect URIs once it has any; declare at least one",
            inertGrants: 0,
          },
        ],
        ["notes-ios", ready],
      ]),
    );
    expect(store.clients.get("insaeng-cli")).toEqual(storedCli);
    expect(store.clients.get("notes-web")?.redirectUris).toEqual([callback]);
    expect(store.clients.get("notes-ios")).toEqual(
      aClient({ id: "notes-ios", grantTypes: ["refresh_token"] }),
    );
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
