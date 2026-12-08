import { describe, expect, it } from "vitest";
import { BootstrapAdminsUseCaseImpl } from "../../../../src/domain/users/use-cases/bootstrap-admins-use-case.js";
import { PromoteSignedUpAdminsUseCaseImpl } from "../../../../src/domain/users/use-cases/promote-signed-up-admins-use-case.js";
import type {
  User,
  UserCreated,
} from "../../../../src/domain/users/user-entity.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

const alice = aUser({ id: "alice", email: "alice@example.com" });
const bob = aUser({ id: "bob", email: "bob@example.com" });
const aliceCreated = { id: "1", userId: "alice", email: "Alice@Example.com" };
const bobCreated = { id: "2", userId: "bob", email: "bob@example.com" };

function signedUp(users: User[], created: UserCreated[]): FakeUsersRepo {
  const repo = new FakeUsersRepo(...users);
  repo.created.push(...created);
  return repo;
}

function promoteSignedUpAdmins(repo: FakeUsersRepo) {
  return new PromoteSignedUpAdminsUseCaseImpl(
    repo,
    new BootstrapAdminsUseCaseImpl(repo),
  );
}

describe("PromoteSignedUpAdminsUseCaseImpl", () => {
  it("promotes created users whose email is listed, ignoring case", async () => {
    const repo = signedUp([alice, bob], [aliceCreated, bobCreated]);

    await expect(
      promoteSignedUpAdmins(repo).execute({
        adminEmails: [" ALICE@example.com "],
      }),
    ).resolves.toEqual({ processed: 2, promoted: ["alice@example.com"] });
    expect(repo.users.get("alice")?.role).toBe("admin");
    expect(repo.users.get("bob")?.role).toBe("user");
  });

  it("marks every event processed, listed or not", async () => {
    const repo = signedUp([alice, bob], [aliceCreated, bobCreated]);

    await promoteSignedUpAdmins(repo).execute({
      adminEmails: ["alice@example.com"],
    });

    expect(repo.processedEventIds).toEqual(new Set(["1", "2"]));
  });

  it("marks a listed user's event processed without promoting an unverified email", async () => {
    const repo = signedUp(
      [aUser({ ...alice, emailVerified: false })],
      [aliceCreated],
    );

    await expect(
      promoteSignedUpAdmins(repo).execute({
        adminEmails: ["alice@example.com"],
      }),
    ).resolves.toEqual({ processed: 1, promoted: [] });
    expect(repo.processedEventIds).toEqual(new Set(["1"]));
  });

  it("does nothing once every event is processed", async () => {
    const repo = signedUp([alice], [aliceCreated]);
    const useCase = promoteSignedUpAdmins(repo);
    const input = { adminEmails: ["alice@example.com"] };

    await useCase.execute(input);

    await expect(useCase.execute(input)).resolves.toEqual({
      processed: 0,
      promoted: [],
    });
    expect(repo.setRoleCalls).toEqual([{ id: "alice", role: "admin" }]);
  });
});
