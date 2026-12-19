import { describe, expect, it } from "vitest";
import { userSubjectGrant } from "../../../../src/domain/grants/grant-entity.js";
import { ListInertGrantsUseCaseImpl } from "../../../../src/domain/grants/use-cases/list-inert-grants-use-case.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";
import {
  aClient,
  anApp,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";

const notes = anApp();
const todo = anApp({
  identity: "https://todo.apps.jaewonyang.com",
  name: "todo",
  roles: [{ name: "owner", description: "Owns lists" }],
});
const removed = "https://gone.apps.jaewonyang.com";

describe("ListInertGrantsUseCaseImpl", () => {
  it("lists nothing when every grant names a defined role", async () => {
    const grants = new FakeGrantsRepo(
      aUserGrant(),
      aUserGrant({ app: todo.identity, role: "owner" }),
    );
    const registry = new FakeRegistryStoreRepo({
      apps: [notes, todo],
      clients: [
        aClient({ grants: [{ app: notes.identity, roles: ["reader"] }] }),
      ],
    });

    await expect(
      new ListInertGrantsUseCaseImpl(grants, registry).execute(),
    ).resolves.toEqual({ apps: [] });
  });

  it("groups user and client grants per app whose role or app is gone", async () => {
    const editor = aUserGrant({ role: "editor" });
    const orphan = aUserGrant({ app: removed, role: "reader" });
    const grants = new FakeGrantsRepo(aUserGrant(), editor, orphan);
    const registry = new FakeRegistryStoreRepo({
      apps: [notes, todo],
      clients: [
        aClient({
          id: "backup",
          grants: [{ app: notes.identity, roles: ["reader", "admin"] }],
        }),
      ],
    });

    await expect(
      new ListInertGrantsUseCaseImpl(grants, registry).execute(),
    ).resolves.toEqual({
      apps: [
        {
          app: notes.identity,
          grants: [
            userSubjectGrant(editor),
            {
              subject: { kind: "client", id: "backup" },
              app: notes.identity,
              role: "admin",
            },
          ],
        },
        { app: removed, grants: [userSubjectGrant(orphan)] },
      ],
    });
  });

  it("keeps grants on a disabled app that still defines the role", async () => {
    const grants = new FakeGrantsRepo(aUserGrant());
    const registry = new FakeRegistryStoreRepo({
      apps: [{ ...notes, enabled: false }],
    });

    await expect(
      new ListInertGrantsUseCaseImpl(grants, registry).execute(),
    ).resolves.toEqual({ apps: [] });
  });

  it("skips grants of disabled clients", async () => {
    const registry = new FakeRegistryStoreRepo({
      apps: [notes],
      clients: [
        aClient({
          grants: [{ app: notes.identity, roles: ["admin"] }],
          enabled: false,
        }),
      ],
    });

    await expect(
      new ListInertGrantsUseCaseImpl(new FakeGrantsRepo(), registry).execute(),
    ).resolves.toEqual({ apps: [] });
  });
});
