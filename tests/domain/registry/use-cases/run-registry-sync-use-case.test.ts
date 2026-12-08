import { describe, expect, it } from "vitest";
import { InMemoryRegistryStatusRepo } from "../../../../src/data/registry/registry-status-repo.js";
import type { SyncStatus } from "../../../../src/domain/registry/registry-entity.js";
import { RunRegistrySyncUseCaseImpl } from "../../../../src/domain/registry/use-cases/run-registry-sync-use-case.js";
import type {
  SyncRegistryOutput,
  SyncRegistryUseCase,
} from "../../../../src/domain/registry/use-cases/sync-registry-use-case.js";
import {
  aDeclaredApp,
  aDeclaredClient,
  FakeDeclaredRegistryRepo,
} from "../../../support/registry/fake-repos.js";

const ready: SyncStatus = { outcome: "ready", inertGrants: 2 };
const unknownApp: SyncStatus = {
  outcome: "conflict",
  reason: "UnknownApp",
  message: "No App is named wiki",
  inertGrants: 0,
};

class StubSyncRegistry implements SyncRegistryUseCase {
  constructor(private readonly output: SyncRegistryOutput) {}

  execute(): Promise<SyncRegistryOutput> {
    return Promise.resolve(this.output);
  }
}

describe("RunRegistrySyncUseCaseImpl", () => {
  it("writes each status back to its declared resource and saves the run", async () => {
    const declared = new FakeDeclaredRegistryRepo(
      [aDeclaredApp({ name: "notes" })],
      [aDeclaredClient({ name: "notes-web" })],
    );
    const statuses = new InMemoryRegistryStatusRepo();
    const ranAt = new Date("2026-12-08T12:00:00Z");
    const output: SyncRegistryOutput = {
      apps: new Map([["notes", ready]]),
      clients: new Map([["notes-web", unknownApp]]),
    };

    await new RunRegistrySyncUseCaseImpl(
      new StubSyncRegistry(output),
      declared,
      statuses,
      () => ranAt,
    ).execute();

    expect(declared.appStatuses).toEqual(new Map([["notes", ready]]));
    expect(declared.clientStatuses).toEqual(
      new Map([["notes-web", unknownApp]]),
    );
    await expect(statuses.readLatest()).resolves.toEqual({
      ranAt,
      apps: output.apps,
      clients: output.clients,
    });
  });
});
