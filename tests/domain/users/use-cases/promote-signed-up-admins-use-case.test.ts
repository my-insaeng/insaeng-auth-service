import { describe, expect, it } from "vitest";
import { BootstrapAdminsUseCaseImpl } from "../../../../src/domain/users/use-cases/bootstrap-admins-use-case.js";
import { PromoteSignedUpAdminsUseCaseImpl } from "../../../../src/domain/users/use-cases/promote-signed-up-admins-use-case.js";
import type { User } from "../../../../src/domain/users/user-entity.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

const alice = aUser({ id: "alice", email: "alice@example.com" });
const bob = aUser({ id: "bob", email: "bob@example.com" });

function signedUp(...users: User[]): FakeUsersRepo {
  const repo = new FakeUsersRepo(...users);
  repo.createdIds.push(...users.map((user) => user.id));
  return repo;
}

async function promoteSignedUpAdmins(
  repo: FakeUsersRepo,
  adminEmails: string[],
): Promise<string[]> {
  const useCase = new PromoteSignedUpAdminsUseCaseImpl(
    repo,
    new BootstrapAdminsUseCaseImpl(repo),
  );
  const promoted: string[] = [];
  for await (const email of useCase.execute({
    adminEmails,
    signal: new AbortController().signal,
  })) {
    promoted.push(email);
  }
  return promoted;
}

describe("PromoteSignedUpAdminsUseCaseImpl", () => {
  it("promotes created users whose email is listed, ignoring case", async () => {
    const repo = signedUp(alice, bob);

    await expect(
      promoteSignedUpAdmins(repo, [" ALICE@example.com "]),
    ).resolves.toEqual(["alice@example.com"]);
    expect(repo.users.get("alice")?.role).toBe("admin");
    expect(repo.users.get("bob")?.role).toBe("user");
  });

  it("leaves created users who are not listed alone", async () => {
    const repo = signedUp(alice, bob);

    await expect(promoteSignedUpAdmins(repo, [])).resolves.toEqual([]);
    expect(repo.setRoleCalls).toEqual([]);
  });

  it("skips a listed user whose email is not verified", async () => {
    const repo = signedUp(aUser({ ...alice, emailVerified: false }));

    await expect(
      promoteSignedUpAdmins(repo, ["alice@example.com"]),
    ).resolves.toEqual([]);
    expect(repo.users.get("alice")?.role).toBe("user");
  });

  it("ignores listed users that were not created on the stream", async () => {
    const repo = new FakeUsersRepo(alice);

    await expect(
      promoteSignedUpAdmins(repo, ["alice@example.com"]),
    ).resolves.toEqual([]);
    expect(repo.setRoleCalls).toEqual([]);
  });
});
