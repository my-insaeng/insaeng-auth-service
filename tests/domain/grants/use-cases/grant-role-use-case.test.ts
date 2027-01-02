import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { describe, expect, it } from "vitest";
import {
  UnknownApp,
  UnknownRole,
  UnknownUser,
} from "../../../../src/domain/grants/grant-entity.js";
import { GrantRoleUseCaseImpl } from "../../../../src/domain/grants/use-cases/grant-role-use-case.js";
import { FakeAssertCan } from "../../../support/authz.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";
import {
  anApp,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };
const disabled = anApp({
  identity: "https://old.apps.jaewonyang.com",
  enabled: false,
});

function buildGrantRole(assertCan = new FakeAssertCan()) {
  const grants = new FakeGrantsRepo();
  const registry = new FakeRegistryStoreRepo({ apps: [anApp(), disabled] });
  const users = new FakeUsersRepo(aUser({ id: aUserGrant().userId }));
  const grantRole = new GrantRoleUseCaseImpl(
    grants,
    registry,
    users,
    assertCan,
  );
  return { grants, grantRole };
}

describe("GrantRoleUseCaseImpl", () => {
  it("grants a defined role once, however often it is asked", async () => {
    const { grants, grantRole } = buildGrantRole();

    await grantRole.execute({ ...aUserGrant(), caller: ada });
    await grantRole.execute({ ...aUserGrant(), caller: ada });

    expect(grants.grants).toEqual([aUserGrant()]);
  });

  it("grants nothing when the grants:write check denies the caller", async () => {
    const assertCan = new FakeAssertCan("deny");
    const { grants, grantRole } = buildGrantRole(assertCan);

    await expect(
      grantRole.execute({ ...aUserGrant(), caller: ada }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(assertCan.checks).toEqual([
      {
        principal: ada,
        action: "grants:write",
        resource: { type: "GrantLedger" },
      },
    ]);
    expect(grants.grants).toEqual([]);
  });

  it.each([
    ["an unknown app", aUserGrant({ app: "https://x.apps.jaewonyang.com" })],
    ["a disabled app", aUserGrant({ app: disabled.identity })],
  ])("refuses %s", async (_, grant) => {
    const { grants, grantRole } = buildGrantRole();

    await expect(
      grantRole.execute({ ...grant, caller: ada }),
    ).rejects.toBeInstanceOf(UnknownApp);
    expect(grants.grants).toEqual([]);
  });

  it("refuses a role the app does not define", async () => {
    const { grantRole } = buildGrantRole();

    await expect(
      grantRole.execute({ ...aUserGrant({ role: "owner" }), caller: ada }),
    ).rejects.toBeInstanceOf(UnknownRole);
  });

  it("refuses a user that does not exist", async () => {
    const { grants, grantRole } = buildGrantRole();
    await expect(
      grantRole.execute({
        ...aUserGrant({ userId: "ghost-user" }),
        caller: ada,
      }),
    ).rejects.toBeInstanceOf(UnknownUser);
    expect(grants.grants).toEqual([]);
  });
});
