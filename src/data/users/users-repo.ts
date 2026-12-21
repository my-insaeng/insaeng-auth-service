import type { User, UserRole } from "../../domain/users/user-entity.js";
import type { UsersRepo } from "../../domain/users/users-repo.js";
import { PostgresBetterAuthInstanceSource } from "../sources/better-auth/better-auth-instance-source.js";
import type {
  BetterAuthUser,
  BetterAuthUserChanges,
  BetterAuthUsersSource,
} from "../sources/better-auth/better-auth-users-source.js";
import { InsaengPluginSource } from "../sources/better-auth/insaeng-plugin-source.js";

function toUserRole(role: string | undefined): UserRole {
  return PostgresBetterAuthInstanceSource.parseRoles(role).includes("admin")
    ? "admin"
    : "user";
}

function toUser(user: BetterAuthUser): User {
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    name: user.name,
    role: toUserRole(user.role),
    banned: user.banned === true,
    system: user.role === InsaengPluginSource.systemRole,
  };
}

export class BetterAuthUsersRepo implements UsersRepo {
  constructor(private readonly source: BetterAuthUsersSource) {}

  async findByEmail(email: string): Promise<User | undefined> {
    const user = await this.source.findUserByEmail(email);
    return user === null ? undefined : toUser(user);
  }

  async findById(id: string): Promise<User | undefined> {
    const user = await this.source.findUserById(id);
    return user === null ? undefined : toUser(user);
  }

  async list(): Promise<User[]> {
    const users = await this.source.listUsers();
    return users.map(toUser);
  }

  setRole(id: string, role: UserRole): Promise<void> {
    return this.update(id, { role });
  }

  async setBanned(id: string, banned: boolean): Promise<void> {
    if (!banned) {
      return this.update(id, {
        banned: false,
        banReason: null,
        banExpires: null,
      });
    }
    await this.update(id, { banned: true, banExpires: null });
    await this.source.deleteUserSessions(id);
    await this.source.revokeUserRefreshTokens(id);
  }

  private async update(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<void> {
    const updated = await this.source.updateUser(id, changes);
    if (updated === null) {
      throw new Error(`Unknown user id ${id}`);
    }
  }
}
