import { z } from "zod";
import type {
  User,
  UserCreated,
  UserRole,
} from "../../domain/users/user-entity.js";
import type { UsersRepo } from "../../domain/users/users-repo.js";
import type {
  BetterAuthSource,
  BetterAuthUser,
  BetterAuthUserChanges,
} from "../sources/better-auth/better-auth-source.js";
import type { DbSource } from "../sources/db/db-source.js";

const userCreatedRow = z.object({
  id: z.string(),
  user_id: z.string(),
  email: z.string(),
});

const noRows = z.never();

function toUserRole(role: string | undefined): UserRole {
  return role === "admin" ? "admin" : "user";
}

function toUser(user: BetterAuthUser): User {
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    name: user.name,
    role: toUserRole(user.role),
    banned: user.banned === true,
  };
}

export class BetterAuthUsersRepo implements UsersRepo {
  constructor(
    private readonly source: BetterAuthSource,
    private readonly db: DbSource,
  ) {}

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
  }

  async listUnprocessedCreated(): Promise<UserCreated[]> {
    const rows = await this.db.query(
      `SELECT id::text, user_id, email
       FROM user_created
       WHERE processed_at IS NULL
       ORDER BY id`,
      [],
      userCreatedRow,
    );
    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      email: row.email,
    }));
  }

  async markCreatedProcessed(eventId: string): Promise<void> {
    await this.db.query(
      `UPDATE user_created
       SET processed_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND processed_at IS NULL`,
      [eventId],
      noRows,
    );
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
