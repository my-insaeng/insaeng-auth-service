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
});
