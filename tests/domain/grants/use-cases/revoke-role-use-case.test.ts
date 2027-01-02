import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { describe, expect, it } from "vitest";
import { RevokeRoleUseCaseImpl } from "../../../../src/domain/grants/use-cases/revoke-role-use-case.js";
import { FakeAssertCan } from "../../../support/authz.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };
const inert = aUserGrant({ app: "https://gone.apps.jaewonyang.com" });

function buildRevokeRole(assertCan = new FakeAssertCan()) {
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

  it("revokes nothing when the grants:write check denies the caller", async () => {
    const assertCan = new FakeAssertCan("deny");
    const { grants, revokeRole } = buildRevokeRole(assertCan);

    await expect(
      revokeRole.execute({ ...aUserGrant(), caller: ada }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(assertCan.checks).toEqual([
      {
        principal: ada,
        action: "grants:write",
        resource: { type: "GrantLedger" },
      },
    ]);
    expect(grants.grants).toHaveLength(2);
  });
});
