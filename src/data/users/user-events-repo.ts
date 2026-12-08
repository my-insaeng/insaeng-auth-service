import { z } from "zod";
import type { UserCreated } from "../../domain/users/user-entity.js";
import type { UserEventsRepo } from "../../domain/users/user-events-repo.js";
import type { DbSource } from "../sources/db/db-source.js";

const userCreatedRow = z.object({
  id: z.string(),
  user_id: z.string(),
  email: z.string(),
});

const noRows = z.never();

export class PostgresUserEventsRepo implements UserEventsRepo {
  constructor(private readonly db: DbSource) {}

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

  async markProcessed(eventId: string): Promise<void> {
    await this.db.query(
      `UPDATE user_created
       SET processed_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND processed_at IS NULL`,
      [eventId],
      noRows,
    );
  }
}
