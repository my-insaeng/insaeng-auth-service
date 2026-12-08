import type { Device } from "./device-entity.js";

export interface DevicesRepo {
  listByUser(userId: string): Promise<Device[]>;
  findById(id: string): Promise<Device | undefined>;
  revoke(id: string): Promise<void>;
}
