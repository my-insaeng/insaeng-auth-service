import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ListUsersUseCaseImpl } from "../../../../src/domain/users/use-cases/list-users-use-case.js";
import {
  createTestAssertCan,
  type TestAssertCan,
} from "../../../support/authz.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };
const alice: Principal = { kind: "user", id: "alice", roles: [] };

let assertCan: TestAssertCan;

beforeAll(async () => {
  assertCan = await createTestAssertCan();
});

function buildListUsers() {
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
  it("lists every user but the system user for an admin", async () => {
    const { users, listUsers } = buildListUsers();

    await expect(listUsers.execute({ caller: ada })).resolves.toEqual(users);
  });

  it("forbids a non-admin", async () => {
    const { listUsers } = buildListUsers();

    await expect(listUsers.execute({ caller: alice })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});
