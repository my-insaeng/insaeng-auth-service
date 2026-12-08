import type { Device as DeviceAttributes } from "../authz/authz-entity.js";

export interface Device {
  readonly id: string;
  readonly userId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export type DeviceResource = { type: "Device"; id?: string } & Pick<
  DeviceAttributes,
  keyof DeviceAttributes
>;

export class NotFound extends Error {
  override readonly name = "NotFound";

  constructor(readonly deviceId: string) {
    super(`Device ${deviceId} not found`);
  }
}

export function deviceResource(ownerId: string, id?: string): DeviceResource {
  const owner = { type: "User" as const, id: ownerId };
  return id === undefined
    ? { type: "Device", owner }
    : { type: "Device", id, owner };
}
