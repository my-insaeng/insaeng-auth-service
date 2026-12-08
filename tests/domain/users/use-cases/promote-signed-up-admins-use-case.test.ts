import { describe, expect, it } from "vitest";
import { BootstrapAdminsUseCaseImpl } from "../../../../src/domain/users/use-cases/bootstrap-admins-use-case.js";
import { PromoteSignedUpAdminsUseCaseImpl } from "../../../../src/domain/users/use-cases/promote-signed-up-admins-use-case.js";
import type { UserCreated } from "../../../../src/domain/users/user-entity.js";
import type { UserEventsRepo } from "../../../../src/domain/users/user-events-repo.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

class FakeUserEventsRepo implements UserEventsRepo {
  readonly processed = new Set<string>();

  constructor(private readonly created: UserCreated[]) {}

  listUnprocessedCreated(): Promise<UserCreated[]> {
    return Promise.resolve(
      this.created.filter((event) => !this.processed.has(event.id)),
    );
  }

  markProcessed(eventId: string): Promise<void> {
    this.processed.add(eventId);
    return Promise.resolve();
  }
}

const alice = aUser({ id: "alice", email: "alice@example.com" });
const bob = aUser({ id: "bob", email: "bob@example.com" });
const aliceCreated = { id: "1", userId: "alice", email: "Alice@Example.com" };
const bobCreated = { id: "2", userId: "bob", email: "bob@example.com" };

function promoteSignedUpAdmins(users: FakeUsersRepo, events: UserEventsRepo) {
  return new PromoteSignedUpAdminsUseCaseImpl(
    events,
    new BootstrapAdminsUseCaseImpl(users),
  );
}

describe("PromoteSignedUpAdminsUseCaseImpl", () => {
  it("promotes created users whose email is listed, ignoring case", async () => {
    const users = new FakeUsersRepo(alice, bob);
    const events = new FakeUserEventsRepo([aliceCreated, bobCreated]);

    await expect(
      promoteSignedUpAdmins(users, events).execute({
        adminEmails: [" ALICE@example.com "],
      }),
    ).resolves.toEqual({ processed: 2, promoted: ["alice@example.com"] });
    expect(users.users.get("alice")?.role).toBe("admin");
    expect(users.users.get("bob")?.role).toBe("user");
  });

  it("marks every event processed, listed or not", async () => {
    const events = new FakeUserEventsRepo([aliceCreated, bobCreated]);

    await promoteSignedUpAdmins(new FakeUsersRepo(alice, bob), events).execute({
      adminEmails: ["alice@example.com"],
    });

    expect(events.processed).toEqual(new Set(["1", "2"]));
  });

  it("marks a listed user's event processed without promoting an unverified email", async () => {
    const users = new FakeUsersRepo(aUser({ ...alice, emailVerified: false }));
    const events = new FakeUserEventsRepo([aliceCreated]);

    await expect(
      promoteSignedUpAdmins(users, events).execute({
        adminEmails: ["alice@example.com"],
      }),
    ).resolves.toEqual({ processed: 1, promoted: [] });
    expect(events.processed).toEqual(new Set(["1"]));
  });

  it("does nothing once every event is processed", async () => {
    const users = new FakeUsersRepo(alice);
    const events = new FakeUserEventsRepo([aliceCreated]);
    const useCase = promoteSignedUpAdmins(users, events);
    const input = { adminEmails: ["alice@example.com"] };

    await useCase.execute(input);

    await expect(useCase.execute(input)).resolves.toEqual({
      processed: 0,
      promoted: [],
    });
    expect(users.setRoleCalls).toEqual([{ id: "alice", role: "admin" }]);
  });
});
