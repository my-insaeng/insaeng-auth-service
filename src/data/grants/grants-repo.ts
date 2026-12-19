import { z } from "zod";
import type { Grant } from "../../domain/grants/grant-entity.js";
import type { GrantsRepo } from "../../domain/grants/grants-repo.js";
import type { DbSource } from "../sources/db/db-source.js";

const grantRow = z.object({
  user_id: z.string(),
  app_identity: z.string(),
  role: z.string(),
});

type GrantRow = z.infer<typeof grantRow>;

const noRows = z.never();

const selectGrants = `SELECT user_id, app_identity, role FROM "grant"`;
const grantOrder = `ORDER BY user_id, app_identity, role`;

function toGrant(row: GrantRow): Grant {
  return {
    userId: row.user_id,
    app: row.app_identity,
    role: row.role,
  };
}

function grantKey(grant: Grant): string[] {
  return [grant.userId, grant.app, grant.role];
}

export class PostgresGrantsRepo implements GrantsRepo {
  constructor(private readonly db: DbSource) {}

  async listAll(): Promise<Grant[]> {
    const rows = await this.db.query(
      `${selectGrants}
       ${grantOrder}`,
      [],
      grantRow,
    );
    return rows.map(toGrant);
  }

  async add(grant: Grant): Promise<void> {
    await this.db.query(
      `INSERT INTO "grant" (user_id, app_identity, role)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      grantKey(grant),
      noRows,
    );
  }

  async remove(grant: Grant): Promise<void> {
    await this.db.query(
      `DELETE FROM "grant"
       WHERE user_id = $1
         AND app_identity = $2
         AND role = $3`,
      grantKey(grant),
      noRows,
    );
  }
}
