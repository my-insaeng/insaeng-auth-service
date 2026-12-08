import type { Device } from "../../domain/devices/device-entity.js";
import type { DevicesRepo } from "../../domain/devices/devices-repo.js";
import type {
  BetterAuthRefreshToken,
  BetterAuthSource,
} from "../sources/better-auth/better-auth-source.js";

export class BetterAuthDevicesRepo implements DevicesRepo {
  constructor(
    private readonly source: BetterAuthSource,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async listByUser(userId: string): Promise<Device[]> {
    const tokens = await this.source.listUnrevokedRefreshTokens(userId);
    return this.toDevices(tokens.filter((token) => this.isChainHead(token)));
  }

  async findById(id: string): Promise<Device | undefined> {
    const token = await this.source.findRefreshToken(id);
    if (token === null || !this.isChainHead(token)) {
      return undefined;
    }
    const [device] = await this.toDevices([token]);
    return device;
  }

  revoke(id: string): Promise<void> {
    return this.source.revokeRefreshToken(id);
  }

  private isChainHead(token: BetterAuthRefreshToken): boolean {
    return (
      token.revoked == null &&
      token.rotatedAt == null &&
      token.expiresAt > this.now()
    );
  }

  private async toDevices(tokens: BetterAuthRefreshToken[]): Promise<Device[]> {
    const clientIds = [...new Set(tokens.map((token) => token.clientId))];
    const clients = await this.source.findOAuthClients(clientIds);
    const clientNames = new Map(
      clients.map((client) => [client.clientId, client.name]),
    );
    return tokens.map((token) => ({
      id: token.id,
      userId: token.userId,
      clientId: token.clientId,
      clientName: clientNames.get(token.clientId) ?? token.clientId,
      createdAt: token.createdAt,
      expiresAt: token.expiresAt,
    }));
  }
}
