import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { describe, expect, it } from "vitest";
import { ListUsersUseCaseImpl } from "../../../../src/domain/users/use-cases/list-users-use-case.js";
import { FakeAssertCan } from "../../../support/authz.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };

function buildListUsers(assertCan = new FakeAssertCan()) {
  const users = [
    aUser({ id: "ada", email: "ada@example.com", role: "admin" }),
    aUser({ id: "alice" }),
  ];
  const listUsers = new ListUsersUseCaseImpl(
    new FakeUsersRepo(...users, aUser({ id: "insaeng-system", system: true })),
    assertCan,
  );
  return { users, listUsers };
}

describe("ListUsersUseCaseImpl", () => {
  it("lists every user but the system user", async () => {
    const { users, listUsers } = buildListUsers();

    await expect(listUsers.execute({ caller: ada })).resolves.toEqual(users);
  });

  it("rethrows Forbidden when the users:list check denies the caller", async () => {
    const assertCan = new FakeAssertCan("deny");
    const { listUsers } = buildListUsers(assertCan);

    await expect(listUsers.execute({ caller: ada })).rejects.toBeInstanceOf(
      Forbidden,
    );
    expect(assertCan.checks).toEqual([
      {
        principal: ada,
        action: "users:list",
        resource: { type: "UserDirectory" },
      },
    ]);
  });
});
