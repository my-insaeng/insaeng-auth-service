import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { describe, expect, it } from "vitest";
import { ListDevicesUseCaseImpl } from "../../../../src/domain/devices/use-cases/list-devices-use-case.js";
import { FakeAssertCan } from "../../../support/authz.js";
import {
  aDevice,
  FakeDevicesRepo,
} from "../../../support/devices/fake-repo.js";

const alice: Principal = { kind: "user", id: "alice", roles: [] };
const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };

describe("ListDevicesUseCaseImpl", () => {
  it("returns only the caller's devices", async () => {
    const laptop = aDevice({ id: "device-1" });
    const theirs = aDevice({ id: "device-2", userId: "ada" });
    const phone = aDevice({ id: "device-3" });
    const repo = new FakeDevicesRepo(laptop, theirs, phone);

    await expect(
      new ListDevicesUseCaseImpl(repo, new FakeAssertCan()).execute({
        caller: alice,
      }),
    ).resolves.toEqual([laptop, phone]);
  });

  it("returns an admin none of another user's devices", async () => {
    const repo = new FakeDevicesRepo(aDevice({ userId: "alice" }));

    await expect(
      new ListDevicesUseCaseImpl(repo, new FakeAssertCan()).execute({
        caller: ada,
      }),
    ).resolves.toEqual([]);
  });

  it("rethrows Forbidden when the devices:read check denies the caller", async () => {
    const assertCan = new FakeAssertCan("deny");

    await expect(
      new ListDevicesUseCaseImpl(new FakeDevicesRepo(), assertCan).execute({
        caller: alice,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(assertCan.checks).toEqual([
      {
        principal: alice,
        action: "devices:read",
        resource: { type: "Device", owner: { type: "User", id: "alice" } },
      },
    ]);
  });
});
