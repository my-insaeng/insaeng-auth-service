import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { describe, expect, it } from "vitest";
import { NotFound } from "../../../../src/domain/devices/device-entity.js";
import { RevokeDeviceUseCaseImpl } from "../../../../src/domain/devices/use-cases/revoke-device-use-case.js";
import { FakeAssertCan } from "../../../support/authz.js";
import {
  aDevice,
  FakeDevicesRepo,
} from "../../../support/devices/fake-repo.js";

const alice: Principal = { kind: "user", id: "alice", roles: [] };
const bob: Principal = { kind: "user", id: "bob", roles: [] };

function buildRevokeDevice(assertCan = new FakeAssertCan()) {
  const device = aDevice({ userId: "alice" });
  const repo = new FakeDevicesRepo(device);
  const revokeDevice = new RevokeDeviceUseCaseImpl(repo, assertCan);
  return { device, repo, revokeDevice };
}

describe("RevokeDeviceUseCaseImpl", () => {
  it("revokes a device", async () => {
    const { device, repo, revokeDevice } = buildRevokeDevice();

    await revokeDevice.execute({ id: device.id, caller: alice });

    expect(repo.devices.has(device.id)).toBe(false);
  });

  it("keeps the device when the devices:revoke check on its owner denies the caller", async () => {
    const assertCan = new FakeAssertCan("deny");
    const { device, repo, revokeDevice } = buildRevokeDevice(assertCan);

    await expect(
      revokeDevice.execute({ id: device.id, caller: bob }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(assertCan.checks).toEqual([
      {
        principal: bob,
        action: "devices:revoke",
        resource: {
          type: "Device",
          id: device.id,
          owner: { type: "User", id: "alice" },
        },
      },
    ]);
    expect(repo.devices.has(device.id)).toBe(true);
  });

  it("throws NotFound for a missing device", async () => {
    const { revokeDevice } = buildRevokeDevice();

    await expect(
      revokeDevice.execute({ id: "missing", caller: alice }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
