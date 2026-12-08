export interface Device {
  readonly id: string;
  readonly userId: string;
  readonly clientId: string;
  readonly clientName: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
}

export class NotFound extends Error {
  override readonly name = "NotFound";

  constructor(readonly deviceId: string) {
    super(`Device ${deviceId} not found`);
  }
}
