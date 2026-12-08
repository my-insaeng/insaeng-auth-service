import { describe, expect, it } from "vitest";
import type {
  App,
  Client,
} from "../../../../src/domain/registry/registry-entity.js";
import { SyncRegistryUseCaseImpl } from "../../../../src/domain/registry/use-cases/sync-registry-use-case.js";
import {
  aDeclaredApp,
  anApp,
  FakeDeclaredRegistryRepo,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";

const ready = { outcome: "ready", inertGrants: 0 };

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
) {
  const store = new RecordingRegistryStoreRepo(stored);
  const sync = new SyncRegistryUseCaseImpl(
    new FakeDeclaredRegistryRepo(...declared),
    store,
  );
  return { store, sync };
}

describe("SyncRegistryUseCaseImpl", () => {
  it("creates declared apps under their host identity", async () => {
    const { store, sync } = setUp([[aDeclaredApp()]]);

    await expect(sync.execute()).resolves.toEqual({
      apps: new Map([["notes", ready]]),
      clients: new Map(),
    });
    expect([...store.apps.values()]).toEqual([anApp()]);
  });

  it("updates stored apps that differ from what is declared", async () => {
    const { store, sync } = setUp(
      [[aDeclaredApp({ displayName: "My Notes" })]],
      { apps: [anApp()] },
    );

    await sync.execute();

    expect(store.apps.get(anApp().identity)?.displayName).toBe("My Notes");
  });

  it("writes nothing for unchanged apps", async () => {
    const { store, sync } = setUp([[aDeclaredApp()]], { apps: [anApp()] });

    await expect(sync.execute()).resolves.toEqual({
      apps: new Map([["notes", ready]]),
      clients: new Map(),
    });
    expect(store.writes).toEqual([]);
  });

  it("disables stored apps that are no longer declared", async () => {
    const { store, sync } = setUp([], { apps: [anApp()] });

    await expect(sync.execute()).resolves.toEqual({
      apps: new Map(),
      clients: new Map(),
    });
    expect(store.apps.get(anApp().identity)?.enabled).toBe(false);
  });

  it("leaves already disabled apps alone", async () => {
    const { store, sync } = setUp([], { apps: [anApp({ enabled: false })] });

    await sync.execute();

    expect(store.writes).toEqual([]);
  });

  it("re-enables a disabled app that is declared again", async () => {
    const { store, sync } = setUp([[aDeclaredApp()]], {
      apps: [anApp({ enabled: false })],
    });

    await sync.execute();

    expect(store.apps.get(anApp().identity)?.enabled).toBe(true);
  });

  it("disables the old identity when an app moves to a new host", async () => {
    const { store, sync } = setUp(
      [[aDeclaredApp({ host: "memo.apps.jaewonyang.com" })]],
      { apps: [anApp()] },
    );

    await sync.execute();

    expect(store.apps.get(anApp().identity)?.enabled).toBe(false);
    expect(store.apps.get("https://memo.apps.jaewonyang.com")?.enabled).toBe(
      true,
    );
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
          {
            outcome: "conflict",
            reason: "DuplicateName",
            message: "More than one App is named notes",
            inertGrants: 0,
          },
        ],
      ]),
    );
    expect(store.writes).toEqual([]);
  });

  it("writes nothing on a second run", async () => {
    const { store, sync } = setUp([
      [
        aDeclaredApp(),
        aDeclaredApp({ name: "memo", host: "memo.apps.jaewonyang.com" }),
      ],
    ]);

    const firstRun = await sync.execute();
    const writesAfterFirstRun = [...store.writes];
    const secondRun = await sync.execute();

    expect(secondRun).toEqual(firstRun);
    expect(store.writes).toEqual(writesAfterFirstRun);
  });
});
