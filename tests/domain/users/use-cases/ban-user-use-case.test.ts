import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { describe, expect, it } from "vitest";
import { BanUserUseCaseImpl } from "../../../../src/domain/users/use-cases/ban-user-use-case.js";
import {
  CannotBanSelf,
  NotFound,
} from "../../../../src/domain/users/user-entity.js";
import { FakeAssertCan } from "../../../support/authz.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };

function buildBanUser(assertCan = new FakeAssertCan()) {
  const repo = new FakeUsersRepo(
    aUser({ id: "ada", email: "ada@example.com", role: "admin" }),
    aUser({ id: "alice" }),
    aUser({ id: "carol", email: "carol@example.com", banned: true }),
    aUser({ id: "insaeng-system", system: true }),
  );
  const banUser = new BanUserUseCaseImpl(repo, assertCan);
  return { repo, banUser };
}

describe("BanUserUseCaseImpl", () => {
  it("bans a user", async () => {
    const { repo, banUser } = buildBanUser();

    await banUser.execute({ id: "alice", banned: true, caller: ada });

    expect(repo.users.get("alice")?.banned).toBe(true);
  });

  it("unbans a banned user", async () => {
    const { repo, banUser } = buildBanUser();

    await banUser.execute({ id: "carol", banned: false, caller: ada });

    expect(repo.users.get("carol")?.banned).toBe(false);
  });

  it("keeps the user unbanned when the users:ban check denies the caller", async () => {
    const assertCan = new FakeAssertCan("deny");
    const { repo, banUser } = buildBanUser(assertCan);

    await expect(
      banUser.execute({ id: "alice", banned: true, caller: ada }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(assertCan.checks).toEqual([
      {
        principal: ada,
        action: "users:ban",
        resource: { type: "UserDirectory" },
      },
    ]);
    expect(repo.users.get("alice")?.banned).toBe(false);
  });

  it("refuses a caller banning themselves", async () => {
    const { repo, banUser } = buildBanUser();

    await expect(
      banUser.execute({ id: "ada", banned: true, caller: ada }),
    ).rejects.toBeInstanceOf(CannotBanSelf);
    expect(repo.users.get("ada")?.banned).toBe(false);
  });

  it("throws NotFound for an unknown user", async () => {
    const { banUser } = buildBanUser();

    await expect(
      banUser.execute({ id: "missing", banned: true, caller: ada }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("throws NotFound for the system user and keeps it unbanned", async () => {
    const { repo, banUser } = buildBanUser();

    await expect(
      banUser.execute({ id: "insaeng-system", banned: true, caller: ada }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(repo.users.get("insaeng-system")?.banned).toBe(false);
  });
});
