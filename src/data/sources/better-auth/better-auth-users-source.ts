import type { UserWithRole } from "better-auth/plugins";
import type {
  BetterAuth,
  BetterAuthInstanceSource,
} from "./better-auth-instance-source.js";

const userPageSize = 100;

export type BetterAuthUser = UserWithRole;
export type BetterAuthUserChanges = Partial<
  Pick<BetterAuthUser, "role" | "banned" | "banReason" | "banExpires">
>;

export interface BetterAuthUsersSource {
  findUserByEmail(email: string): Promise<BetterAuthUser | null>;
  findUserById(id: string): Promise<BetterAuthUser | null>;
  listUsers(): Promise<BetterAuthUser[]>;
  updateUser(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<BetterAuthUser | null>;
  deleteUserSessions(userId: string): Promise<void>;
  revokeUserRefreshTokens(userId: string): Promise<void>;
}

export class PostgresBetterAuthUsersSource implements BetterAuthUsersSource {
  private readonly auth: BetterAuth;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
  }

  async findUserByEmail(email: string): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    const found = await internalAdapter.findUserByEmail(email);
    return found === null ? null : (found.user as BetterAuthUser);
  }

  async findUserById(id: string): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    return (await internalAdapter.findUserById(id)) as BetterAuthUser | null;
  }

  async listUsers(): Promise<BetterAuthUser[]> {
    const { internalAdapter } = await this.auth.$context;
    const users: BetterAuthUser[] = [];
    for (;;) {
      const page = (await internalAdapter.listUsers(
        userPageSize,
        users.length,
        { field: "id", direction: "asc" },
      )) as BetterAuthUser[];
      users.push(...page);
      if (page.length < userPageSize) {
        return users;
      }
    }
  }

  async updateUser(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    return (await internalAdapter.updateUser(
      id,
      changes,
    )) as BetterAuthUser | null;
  }

  async deleteUserSessions(userId: string): Promise<void> {
    const { internalAdapter } = await this.auth.$context;
    await internalAdapter.deleteUserSessions(userId);
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    const { adapter } = await this.auth.$context;
    await adapter.updateMany({
      model: "oauthRefreshToken",
      where: [
        { field: "userId", value: userId },
        { field: "revoked", value: null },
      ],
      update: { revoked: new Date() },
    });
  }
}
