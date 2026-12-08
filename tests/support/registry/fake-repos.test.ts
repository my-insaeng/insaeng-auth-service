import { describe, expect, it } from "vitest";
import {
  aDeclaredApp,
  aDeclaredClient,
  FakeDeclaredRegistryRepo,
  FakeRegistryStoreRepo,
} from "./fake-repos.js";
import { describeRegistryStoreRepoContract } from "./registry-store-repo-contract.js";

describeRegistryStoreRepoContract("FakeRegistryStoreRepo", () =>
  Promise.resolve(new FakeRegistryStoreRepo()),
);

describe("FakeDeclaredRegistryRepo", () => {
  it("lists the declared apps and clients", async () => {
    const app = aDeclaredApp();
    const client = aDeclaredClient();
    const repo = new FakeDeclaredRegistryRepo([app], [client]);

    await expect(repo.listApps()).resolves.toEqual([app]);
    await expect(repo.listClients()).resolves.toEqual([client]);
  });

  it("records the latest status per declared resource", async () => {
    const repo = new FakeDeclaredRegistryRepo(
      [aDeclaredApp()],
      [aDeclaredClient()],
    );
    const conflict = {
      outcome: "conflict",
      reason: "UnknownApp",
      message: "app tasks is not declared",
      inertGrants: 0,
    } as const;

    await repo.writeAppStatus("notes", conflict);
    await repo.writeAppStatus("notes", { outcome: "ready", inertGrants: 2 });
    await repo.writeClientStatus("insaeng-cli", conflict);

    expect(repo.appStatuses.get("notes")).toEqual({
      outcome: "ready",
      inertGrants: 2,
    });
    expect(repo.clientStatuses.get("insaeng-cli")).toEqual(conflict);
  });

  it("ignores status for a resource that is no longer declared", async () => {
    const repo = new FakeDeclaredRegistryRepo();

    await repo.writeAppStatus("gone", { outcome: "ready", inertGrants: 0 });
    await repo.writeClientStatus("gone", { outcome: "ready", inertGrants: 0 });

    expect(repo.appStatuses.size).toBe(0);
    expect(repo.clientStatuses.size).toBe(0);
  });
});
