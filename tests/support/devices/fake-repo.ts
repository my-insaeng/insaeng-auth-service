import type { Device } from "../../../src/domain/devices/device-entity.js";
import type { DevicesRepo } from "../../../src/domain/devices/devices-repo.js";

export function aDevice(overrides: Partial<Device> = {}): Device {
  return {
    id: "device-1",
    userId: "alice",
    clientId: "insaeng-cli",
    clientName: "insaeng CLI",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    expiresAt: new Date("2026-02-01T00:00:00.000Z"),
    ...overrides,
  };
}

export class FakeDevicesRepo implements DevicesRepo {
  readonly devices = new Map<string, Device>();

  constructor(...seed: Device[]) {
    for (const device of seed) {
      this.devices.set(device.id, device);
    }
  }

  listByUser(userId: string): Promise<Device[]> {
    const owned = [...this.devices.values()].filter(
      (device) => device.userId === userId,
    );
    return Promise.resolve(owned);
  }

  findById(id: string): Promise<Device | undefined> {
    return Promise.resolve(this.devices.get(id));
  }

  revoke(id: string): Promise<void> {
    this.devices.delete(id);
    return Promise.resolve();
  }
}
