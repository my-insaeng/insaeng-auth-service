import type {
  BetterAuth,
  BetterAuthInstanceSource,
} from "./better-auth-instance-source.js";

export interface BetterAuthRefreshToken {
  id: string;
  userId: string;
  clientId: string;
  createdAt: Date;
  expiresAt: Date;
  revoked?: Date | null;
  rotatedAt?: Date | null;
}

export interface BetterAuthDevicesSource {
  listUnrevokedRefreshTokens(userId: string): Promise<BetterAuthRefreshToken[]>;
  findRefreshToken(id: string): Promise<BetterAuthRefreshToken | null>;
  revokeRefreshToken(id: string): Promise<void>;
}

export class PostgresBetterAuthDevicesSource implements BetterAuthDevicesSource {
  private readonly auth: BetterAuth;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
  }

  async listUnrevokedRefreshTokens(
    userId: string,
  ): Promise<BetterAuthRefreshToken[]> {
    const { adapter } = await this.auth.$context;
    return adapter.findMany<BetterAuthRefreshToken>({
      model: "oauthRefreshToken",
      where: [
        { field: "userId", value: userId },
        { field: "revoked", value: null },
      ],
      sortBy: { field: "createdAt", direction: "asc" },
    });
  }

  async findRefreshToken(id: string): Promise<BetterAuthRefreshToken | null> {
    const { adapter } = await this.auth.$context;
    return adapter.findOne<BetterAuthRefreshToken>({
      model: "oauthRefreshToken",
      where: [{ field: "id", value: id }],
    });
  }

  async revokeRefreshToken(id: string): Promise<void> {
    await this.auth.api.insaengEndRefreshChain({ body: { id } });
  }
}
