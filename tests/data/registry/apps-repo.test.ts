import { describe, expect, it, vi } from "vitest";
import { SnapshotAppsRepo } from "../../../src/data/registry/apps-repo.js";
import {
  anApp,
  FakeRegistryStoreRepo,
} from "../../support/registry/fake-repos.js";

describe("SnapshotAppsRepo", () => {
  it("lists no apps before the first load", async () => {
    const repo = new SnapshotAppsRepo(
      new FakeRegistryStoreRepo({ apps: [anApp()] }),
    );

    await expect(repo.listApps()).resolves.toEqual([]);
  });

  it("lists the stored apps from the last load without reading the store again", async () => {
    const store = new FakeRegistryStoreRepo({ apps: [anApp()] });
    const repo = new SnapshotAppsRepo(store);
    await repo.load();
    const listStored = vi.spyOn(store, "listApps");
    await store.upsertApp(anApp({ identity: "https://later.test" }));

    await expect(repo.listApps()).resolves.toEqual([anApp()]);
    expect(listStored).not.toHaveBeenCalled();
  });
});
