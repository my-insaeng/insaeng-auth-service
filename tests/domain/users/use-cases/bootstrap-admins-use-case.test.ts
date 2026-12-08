import { describe, expect, it } from "vitest";
import { BootstrapAdminsUseCaseImpl } from "../../../../src/domain/users/use-cases/bootstrap-admins-use-case.js";
import { aUser, FakeUsersRepo } from "../../../support/users/fake-repo.js";

const alice = aUser({ id: "alice", email: "alice@example.com" });
const bob = aUser({ id: "bob", email: "bob@example.com" });

describe("BootstrapAdminsUseCaseImpl", () => {
  it("promotes verified users in the list to admin", async () => {
    const repo = new FakeUsersRepo(alice, bob);

    await expect(
      new BootstrapAdminsUseCaseImpl(repo).execute({
        emails: ["alice@example.com"],
      }),
    ).resolves.toEqual({ promoted: ["alice@example.com"] });
    expect(repo.users.get("alice")?.role).toBe("admin");
    expect(repo.users.get("bob")?.role).toBe("user");
  });

  it("matches emails case-insensitively and ignores surrounding spaces", async () => {
    const repo = new FakeUsersRepo(alice);

    await expect(
      new BootstrapAdminsUseCaseImpl(repo).execute({
        emails: ["  Alice@Example.COM "],
      }),
    ).resolves.toEqual({ promoted: ["alice@example.com"] });
    expect(repo.users.get("alice")?.role).toBe("admin");
  });

  it("skips users whose email is not verified", async () => {
    const repo = new FakeUsersRepo(aUser({ ...alice, emailVerified: false }));

    await expect(
      new BootstrapAdminsUseCaseImpl(repo).execute({
        emails: ["alice@example.com"],
      }),
    ).resolves.toEqual({ promoted: [] });
    expect(repo.users.get("alice")?.role).toBe("user");
  });

  it("skips emails with no user and blank entries", async () => {
    const repo = new FakeUsersRepo(alice);

    await expect(
      new BootstrapAdminsUseCaseImpl(repo).execute({
        emails: ["nobody@example.com", "", "   "],
      }),
    ).resolves.toEqual({ promoted: [] });
    expect(repo.setRoleCalls).toEqual([]);
  });

  it("never demotes an admin missing from the list", async () => {
    const repo = new FakeUsersRepo(aUser({ ...bob, role: "admin" }), alice);

    await new BootstrapAdminsUseCaseImpl(repo).execute({
      emails: ["alice@example.com"],
    });

    expect(repo.users.get("bob")?.role).toBe("admin");
    expect(repo.setRoleCalls).toEqual([{ id: "alice", role: "admin" }]);
  });

  it("changes nothing when run twice", async () => {
    const repo = new FakeUsersRepo(alice);
    const bootstrapAdmins = new BootstrapAdminsUseCaseImpl(repo);
    const emails = ["alice@example.com", "ALICE@example.com"];

    await bootstrapAdmins.execute({ emails });
    await expect(bootstrapAdmins.execute({ emails })).resolves.toEqual({
      promoted: [],
    });
    expect(repo.setRoleCalls).toEqual([{ id: "alice", role: "admin" }]);
  });
});
