import { describe, expect, it } from "vitest";
import { InMemoryRegistryStatusRepo } from "../../../src/data/registry/registry-status-repo.js";

function aRun(ranAt: string) {
  return {
    ranAt: new Date(ranAt),
    apps: new Map([["notes", { outcome: "ready", inertGrants: 0 } as const]]),
    clients: new Map(),
  };
}

describe("InMemoryRegistryStatusRepo", () => {
  it("reads nothing before the first save", async () => {
    await expect(
      new InMemoryRegistryStatusRepo().readLatest(),
    ).resolves.toBeUndefined();
  });

  it("reads back the latest saved run", async () => {
    const repo = new InMemoryRegistryStatusRepo();
    const latest = aRun("2026-12-07T09:00:30Z");

    await repo.saveLatest(aRun("2026-12-07T09:00:00Z"));
    await repo.saveLatest(latest);

    await expect(repo.readLatest()).resolves.toBe(latest);
  });
});
