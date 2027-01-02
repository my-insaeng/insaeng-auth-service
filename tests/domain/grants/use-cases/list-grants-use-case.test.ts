import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { describe, expect, it } from "vitest";
import { ListGrantsUseCaseImpl } from "../../../../src/domain/grants/use-cases/list-grants-use-case.js";
import { FakeAssertCan } from "../../../support/authz.js";
import {
  aUserGrant,
  FakeGrantsRepo,
} from "../../../support/grants/fake-repo.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };
const todo = "https://todo.apps.jaewonyang.com";
const aliceNotes = aUserGrant();
const aliceTodo = aUserGrant({ app: todo, role: "owner" });
const carolTodo = aUserGrant({
  userId: "carol",
  app: todo,
});

function buildListGrants(assertCan = new FakeAssertCan()) {
  const grants = new FakeGrantsRepo(aliceNotes, aliceTodo, carolTodo);
  return new ListGrantsUseCaseImpl(grants, assertCan);
}

describe("ListGrantsUseCaseImpl", () => {
  it("lists every grant", async () => {
    const listGrants = buildListGrants();

    await expect(listGrants.execute({ caller: ada })).resolves.toEqual([
      aliceNotes,
      aliceTodo,
      carolTodo,
    ]);
  });

  it("rethrows Forbidden when the grants:read check denies the caller", async () => {
    const assertCan = new FakeAssertCan("deny");
    const listGrants = buildListGrants(assertCan);

    await expect(listGrants.execute({ caller: ada })).rejects.toBeInstanceOf(
      Forbidden,
    );
    expect(assertCan.checks).toEqual([
      {
        principal: ada,
        action: "grants:read",
        resource: { type: "GrantLedger" },
      },
    ]);
  });
});
