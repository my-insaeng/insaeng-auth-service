import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { InMemoryRegistryStatusRepo } from "../../../../src/data/registry/registry-status-repo.js";
import { userSubjectGrant } from "../../../../src/domain/grants/grant-entity.js";
import { ListInertGrantsUseCaseImpl } from "../../../../src/domain/grants/use-cases/list-inert-grants-use-case.js";
import type { SyncStatus } from "../../../../src/domain/registry/registry-entity.js";
import { ReadRegistryStatusUseCaseImpl } from "../../../../src/domain/registry/use-cases/read-registry-status-use-case.js";
import {
  createTestAssertCan,
  type TestAssertCan,
} from "../../../support/authz.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";
import {
  aClient,
  anApp,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };
const alice: Principal = { kind: "user", id: "alice", roles: [] };
const ranAt = new Date("2026-12-07T09:00:00Z");
const ready: SyncStatus = { outcome: "ready", inertGrants: 1 };
const duplicateName: SyncStatus = {
  outcome: "conflict",
  reason: "DuplicateName",
  message: "More than one Client is named insaeng-cli",
  inertGrants: 0,
};

let assertCan: TestAssertCan;

beforeAll(async () => {
  assertCan = await createTestAssertCan();
});

function buildReadRegistryStatus() {
  const store = new FakeRegistryStoreRepo({
    apps: [anApp(), anApp({ identity: "https://todo.example", name: "todo" })],
    clients: [aClient()],
  });
  const statuses = new InMemoryRegistryStatusRepo();
  const inertGrant = aUserGrant({ role: "editor" });
  const readRegistryStatus = new ReadRegistryStatusUseCaseImpl(
    store,
    statuses,
    new ListInertGrantsUseCaseImpl(new FakeGrantsRepo(inertGrant), store),
    assertCan,
  );
  return { statuses, inertGrant, readRegistryStatus };
}

describe("ReadRegistryStatusUseCaseImpl", () => {
  it("returns each stored entry with its latest status and the inert grants", async () => {
    const { statuses, inertGrant, readRegistryStatus } =
      buildReadRegistryStatus();
    await statuses.saveLatest({
      ranAt,
      apps: new Map([["notes", ready]]),
      clients: new Map([["insaeng-cli", duplicateName]]),
    });

    await expect(readRegistryStatus.execute({ caller: ada })).resolves.toEqual({
      lastSyncedAt: ranAt,
      apps: [
        { app: anApp(), status: ready },
        { app: anApp({ identity: "https://todo.example", name: "todo" }) },
      ],
      clients: [{ client: aClient(), status: duplicateName }],
      inertGrants: [
        { app: inertGrant.app, grants: [userSubjectGrant(inertGrant)] },
      ],
    });
  });

  it("returns no statuses before the first sync", async () => {
    const { readRegistryStatus } = buildReadRegistryStatus();

    const output = await readRegistryStatus.execute({ caller: ada });

    expect(output).not.toHaveProperty("lastSyncedAt");
    expect(output.apps.map((entry) => "status" in entry)).toEqual([
      false,
      false,
    ]);
    expect(output.clients).toEqual([{ client: aClient() }]);
  });

  it("forbids a non-admin", async () => {
    const { readRegistryStatus } = buildReadRegistryStatus();

    await expect(
      readRegistryStatus.execute({ caller: alice }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
