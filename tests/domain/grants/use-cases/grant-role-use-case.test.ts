import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { beforeAll, describe, expect, it } from "vitest";
import {
  ClientGrantsAreDeclared,
  UnknownApp,
  UnknownRole,
  UnknownUser,
} from "../../../../src/domain/grants/grant-entity.js";
import { GrantRoleUseCaseImpl } from "../../../../src/domain/grants/use-cases/grant-role-use-case.js";
import {
  createTestAssertCan,
  type TestAssertCan,
} from "../../../support/authz.js";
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
const bob: Principal = { kind: "user", id: "bob", roles: [] };
const disabled = anApp({
  identity: "https://old.apps.jaewonyang.com",
  enabled: false,
});

let assertCan: TestAssertCan;

beforeAll(async () => {
  assertCan = await createTestAssertCan();
});

function buildGrantRole() {
  const grants = new FakeGrantsRepo();
  const registry = new FakeRegistryStoreRepo({ apps: [anApp(), disabled] });
  const users = new FakeUsersRepo(aUser({ id: aUserGrant().subject.id }));
  const grantRole = new GrantRoleUseCaseImpl(
    grants,
    registry,
    users,
    assertCan,
  );
  return { grants, grantRole };
}

describe("GrantRoleUseCaseImpl", () => {
  it("grants a defined role once, however often an admin asks", async () => {
    const { grants, grantRole } = buildGrantRole();

    await grantRole.execute({ ...aUserGrant(), caller: ada });
    await grantRole.execute({ ...aUserGrant(), caller: ada });

    expect(grants.grants).toEqual([aUserGrant()]);
  });

  it("forbids a non-admin", async () => {
    const { grants, grantRole } = buildGrantRole();

    await expect(
      grantRole.execute({ ...aUserGrant(), caller: bob }),
    ).rejects.toBeInstanceOf(Forbidden);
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
    const subject = { kind: "user", id: "ghost-user" } as const;

    await expect(
      grantRole.execute({ ...aUserGrant({ subject }), caller: ada }),
    ).rejects.toBeInstanceOf(UnknownUser);
    expect(grants.grants).toEqual([]);
  });

  it("refuses a client subject", async () => {
    const { grantRole } = buildGrantRole();
    const subject = { kind: "client", id: "insaeng-cli" } as const;

    await expect(
      grantRole.execute({ ...aUserGrant({ subject }), caller: ada }),
    ).rejects.toBeInstanceOf(ClientGrantsAreDeclared);
  });
});
