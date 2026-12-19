import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ListGrantsUseCaseImpl } from "../../../../src/domain/grants/use-cases/list-grants-use-case.js";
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
const todo = "https://todo.apps.jaewonyang.com";
const aliceNotes = aUserGrant();
const aliceTodo = aUserGrant({ app: todo, role: "owner" });
const carolTodo = aUserGrant({
  subject: { kind: "user", id: "carol" },
  app: todo,
});

let assertCan: TestAssertCan;

beforeAll(async () => {
  assertCan = await createTestAssertCan();
});

function buildListGrants() {
  const grants = new FakeGrantsRepo(aliceNotes, aliceTodo, carolTodo);
  return new ListGrantsUseCaseImpl(grants, assertCan);
}

describe("ListGrantsUseCaseImpl", () => {
  it("lists every grant for an admin", async () => {
    const listGrants = buildListGrants();

    await expect(listGrants.execute({ caller: ada })).resolves.toEqual([
      aliceNotes,
      aliceTodo,
      carolTodo,
    ]);
  });

  it("forbids a non-admin", async () => {
    const listGrants = buildListGrants();

    await expect(listGrants.execute({ caller: bob })).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});
