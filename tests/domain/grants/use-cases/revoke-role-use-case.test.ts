import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ClientGrantsAreDeclared } from "../../../../src/domain/grants/grant-entity.js";
import { RevokeRoleUseCaseImpl } from "../../../../src/domain/grants/use-cases/revoke-role-use-case.js";
import {
  createTestAssertCan,
  type TestAssertCan,
} from "../../../support/authz.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };
const bob: Principal = { kind: "user", id: "bob", roles: [] };
const inert = aUserGrant({ app: "https://gone.apps.jaewonyang.com" });

let assertCan: TestAssertCan;

beforeAll(async () => {
  assertCan = await createTestAssertCan();
});

function buildRevokeRole() {
  const grants = new FakeGrantsRepo(aUserGrant(), inert);
  const revokeRole = new RevokeRoleUseCaseImpl(grants, assertCan);
  return { grants, revokeRole };
}

describe("RevokeRoleUseCaseImpl", () => {
  it("revokes a grant, then does nothing when asked again", async () => {
    const { grants, revokeRole } = buildRevokeRole();

    await revokeRole.execute({ ...aUserGrant(), caller: ada });
    await revokeRole.execute({ ...aUserGrant(), caller: ada });

    expect(grants.grants).toEqual([inert]);
  });

  it("revokes a grant on an app that is gone", async () => {
    const { grants, revokeRole } = buildRevokeRole();

    await revokeRole.execute({ ...inert, caller: ada });

    expect(grants.grants).toEqual([aUserGrant()]);
  });

  it("forbids a non-admin", async () => {
    const { grants, revokeRole } = buildRevokeRole();

    await expect(
      revokeRole.execute({ ...aUserGrant(), caller: bob }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(grants.grants).toHaveLength(2);
  });

  it("refuses a client subject", async () => {
    const { revokeRole } = buildRevokeRole();
    const subject = { kind: "client", id: "insaeng-cli" } as const;

    await expect(
      revokeRole.execute({ ...aUserGrant({ subject }), caller: ada }),
    ).rejects.toBeInstanceOf(ClientGrantsAreDeclared);
  });
});
