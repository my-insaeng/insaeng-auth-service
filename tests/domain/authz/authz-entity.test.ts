import { fileURLToPath } from "node:url";
import {
  createAuthData,
  createAuthDomain,
  type AuthResource,
} from "@insaeng/auth";
import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { TestIssuerSource } from "@insaeng/auth/testing";
import { beforeAll, describe, expect, it } from "vitest";
import type { Action } from "../../../src/domain/authz/authz-entity.js";

const authzDir = fileURLToPath(new URL("../../../authz", import.meta.url));

const admin: Principal = { kind: "user", id: "ada", roles: ["admin"] };
const member: Principal = { kind: "user", id: "bob", roles: [] };

const adminChecks: [Action, AuthResource][] = [
  ["users:list", { type: "UserDirectory" }],
  ["users:ban", { type: "UserDirectory" }],
  ["grants:read", { type: "GrantLedger" }],
  ["grants:write", { type: "GrantLedger" }],
  ["registry:read", { type: "AppRegistry" }],
];

const deviceActions: Action[] = ["devices:read", "devices:revoke"];

function deviceOwnedBy(ownerId: string): AuthResource {
  return { type: "Device", owner: { type: "User", id: ownerId } };
}

let assertCan: ReturnType<typeof createAuthDomain>["assertCan"];

beforeAll(async () => {
  const issuer = await TestIssuerSource.create();
  ({ assertCan } = createAuthDomain(
    createAuthData({
      keys: issuer.keys,
      issuer: issuer.issuer,
      audience: issuer.audience,
      authzDir,
    }),
  ));
});

function check(principal: Principal, action: Action, resource: AuthResource) {
  return assertCan.execute({ principal, action, resource });
}

describe("admin policies", () => {
  it.each(adminChecks)("permit an admin to %s", async (action, resource) => {
    await expect(check(admin, action, resource)).resolves.toBeUndefined();
  });

  it.each(adminChecks)("forbid a non-admin to %s", async (action, resource) => {
    await expect(check(member, action, resource)).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});

describe("account policies", () => {
  it.each(deviceActions)("permit %s on the caller's device", async (action) => {
    await expect(
      check(member, action, deviceOwnedBy(member.id)),
    ).resolves.toBeUndefined();
  });

  it.each(deviceActions)(
    "forbid %s on another user's device",
    async (action) => {
      await expect(
        check(member, action, deviceOwnedBy(admin.id)),
      ).rejects.toBeInstanceOf(Forbidden);
    },
  );

  it.each(deviceActions)(
    "forbid an admin %s on another user's device",
    async (action) => {
      await expect(
        check(admin, action, deviceOwnedBy(member.id)),
      ).rejects.toBeInstanceOf(Forbidden);
    },
  );
});
