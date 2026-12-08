import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { NotFound } from "../../../../src/domain/devices/device-entity.js";
import { RevokeDeviceUseCaseImpl } from "../../../../src/domain/devices/use-cases/revoke-device-use-case.js";
import {
  createTestAssertCan,
  type TestAssertCan,
} from "../../../support/authz.js";
import {
  aDevice,
  FakeDevicesRepo,
} from "../../../support/devices/fake-repo.js";

const alice: Principal = { kind: "user", id: "alice", roles: [] };
const bob: Principal = { kind: "user", id: "bob", roles: [] };
const ada: Principal = { kind: "user", id: "ada", roles: ["admin"] };

let assertCan: TestAssertCan;

beforeAll(async () => {
  assertCan = await createTestAssertCan();
});

function buildRevokeDevice() {
  const device = aDevice({ userId: "alice" });
  const repo = new FakeDevicesRepo(device);
  const revokeDevice = new RevokeDeviceUseCaseImpl(repo, assertCan);
  return { device, repo, revokeDevice };
}

describe("RevokeDeviceUseCaseImpl", () => {
  it("revokes the owner's device", async () => {
    const { device, repo, revokeDevice } = buildRevokeDevice();

    await revokeDevice.execute({ id: device.id, caller: alice });

    expect(repo.devices.has(device.id)).toBe(false);
  });

  it.each([
    ["another user", bob],
    ["an admin", ada],
  ])("forbids %s and keeps the device", async (_, caller) => {
    const { device, repo, revokeDevice } = buildRevokeDevice();

    await expect(
      revokeDevice.execute({ id: device.id, caller }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(repo.devices.has(device.id)).toBe(true);
  });

  it("throws NotFound for a missing device", async () => {
    const { revokeDevice } = buildRevokeDevice();

    await expect(
      revokeDevice.execute({ id: "missing", caller: alice }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
