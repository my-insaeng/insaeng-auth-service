import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { ListDevicesUseCaseImpl } from "../../../../src/domain/devices/use-cases/list-devices-use-case.js";
import {
  createTestAssertCan,
  type TestAssertCan,
} from "../../../support/authz.js";
import {
  aDevice,
  FakeDevicesRepo,
} from "../../../support/devices/fake-repo.js";

const alice: Principal = { kind: "user", id: "alice", roles: [] };
const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };

let assertCan: TestAssertCan;

beforeAll(async () => {
  assertCan = await createTestAssertCan();
});

describe("ListDevicesUseCaseImpl", () => {
  it("returns only the caller's devices", async () => {
    const laptop = aDevice({ id: "device-1" });
    const theirs = aDevice({ id: "device-2", userId: "ada" });
    const phone = aDevice({ id: "device-3" });
    const repo = new FakeDevicesRepo(laptop, theirs, phone);

    await expect(
      new ListDevicesUseCaseImpl(repo, assertCan).execute({ caller: alice }),
    ).resolves.toEqual([laptop, phone]);
  });

  it("returns an admin none of another user's devices", async () => {
    const repo = new FakeDevicesRepo(aDevice({ userId: "alice" }));

    await expect(
      new ListDevicesUseCaseImpl(repo, assertCan).execute({ caller: ada }),
    ).resolves.toEqual([]);
  });

  it("rethrows Forbidden when the check denies the caller", async () => {
    const denyAll = {
      execute: () => Promise.reject(new Forbidden("devices:read")),
    };

    await expect(
      new ListDevicesUseCaseImpl(new FakeDevicesRepo(), denyAll).execute({
        caller: alice,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
