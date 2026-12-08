import { describe, expect, it } from "vitest";
import type { GrantSubject } from "../../../../src/domain/grants/grant-entity.js";
import { RolesForPrincipalUseCaseImpl } from "../../../../src/domain/grants/use-cases/roles-for-principal-use-case.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";
import {
  aClient,
  anApp,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";

const notes = anApp({
  roles: [
    { name: "reader", description: "Reads notes" },
    { name: "writer", description: "Writes notes" },
  ],
});
const alice = { kind: "user", id: "alice" } as const;
const backup = { kind: "client", id: "backup" } as const;

function rolesFor(
  grants: FakeGrantsRepo,
  registry: FakeRegistryStoreRepo,
  subject: GrantSubject,
  app = notes.identity,
): Promise<string[]> {
  return new RolesForPrincipalUseCaseImpl(grants, registry)
    .execute({ subject, app })
    .then(({ roles }) => roles);
}

describe("RolesForPrincipalUseCaseImpl", () => {
  it("returns a user's roles on the app", async () => {
    const grants = new FakeGrantsRepo(
      aUserGrant({ role: "reader" }),
      aUserGrant({ role: "writer" }),
      aUserGrant({ subject: { kind: "user", id: "bob" }, role: "writer" }),
      aUserGrant({ app: "https://todo.apps.jaewonyang.com", role: "owner" }),
    );
    const registry = new FakeRegistryStoreRepo({ apps: [notes] });

    await expect(rolesFor(grants, registry, alice)).resolves.toEqual([
      "reader",
      "writer",
    ]);
  });

  it("returns a client's roles from its stored grants", async () => {
    const registry = new FakeRegistryStoreRepo({
      apps: [notes],
      clients: [
        aClient({
          id: "backup",
          type: "service",
          grants: [
            { app: notes.identity, roles: ["reader", "reader"] },
            { app: "https://todo.apps.jaewonyang.com", roles: ["owner"] },
          ],
        }),
      ],
    });

    await expect(
      rolesFor(new FakeGrantsRepo(), registry, backup),
    ).resolves.toEqual(["reader"]);
  });

  it("ignores user grants stored for a client id", async () => {
    const grants = new FakeGrantsRepo(aUserGrant({ subject: backup }));
    const registry = new FakeRegistryStoreRepo({ apps: [notes] });

    await expect(rolesFor(grants, registry, backup)).resolves.toEqual([]);
  });

  it("drops roles the app no longer defines", async () => {
    const grants = new FakeGrantsRepo(
      aUserGrant({ role: "reader" }),
      aUserGrant({ role: "editor" }),
    );
    const registry = new FakeRegistryStoreRepo({ apps: [notes] });

    await expect(rolesFor(grants, registry, alice)).resolves.toEqual([
      "reader",
    ]);
  });

  it("returns no roles on a disabled or unknown app", async () => {
    const grants = new FakeGrantsRepo(aUserGrant());
    const registry = new FakeRegistryStoreRepo({
      apps: [{ ...notes, enabled: false }],
    });

    await expect(rolesFor(grants, registry, alice)).resolves.toEqual([]);
    await expect(
      rolesFor(grants, registry, alice, "https://unknown.apps.jaewonyang.com"),
    ).resolves.toEqual([]);
  });

  it("returns no roles for a disabled or unknown client", async () => {
    const disabledBackup = aClient({
      id: "backup",
      grants: [{ app: notes.identity, roles: ["reader"] }],
      enabled: false,
    });
    const registry = new FakeRegistryStoreRepo({
      apps: [notes],
      clients: [disabledBackup],
    });

    await expect(
      rolesFor(new FakeGrantsRepo(), registry, backup),
    ).resolves.toEqual([]);
    await expect(
      rolesFor(new FakeGrantsRepo(), registry, {
        kind: "client",
        id: "nobody",
      }),
    ).resolves.toEqual([]);
  });
});
