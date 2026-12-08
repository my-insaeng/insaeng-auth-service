import { z } from "zod";
import type { Grant, GrantSubject } from "../../domain/grants/grant-entity.js";
import type { GrantsRepo } from "../../domain/grants/grants-repo.js";
import type { DbSource } from "../sources/db/db-source.js";

const grantRow = z.object({
  subject_kind: z.enum(["user", "client"]),
  subject_id: z.string(),
  app_identity: z.string(),
  role: z.string(),
});

type GrantRow = z.infer<typeof grantRow>;

const noRows = z.never();

const selectGrants = `SELECT subject_kind, subject_id, app_identity, role FROM "grant"`;
const grantOrder = `ORDER BY subject_kind, subject_id, app_identity, role`;

function toGrant(row: GrantRow): Grant {
  return {
    subject: { kind: row.subject_kind, id: row.subject_id },
    app: row.app_identity,
    role: row.role,
  };
}

function grantKey(grant: Grant): string[] {
  return [grant.subject.kind, grant.subject.id, grant.app, grant.role];
}

export class PostgresGrantsRepo implements GrantsRepo {
  constructor(private readonly db: DbSource) {}

  async listBySubject(subject: GrantSubject): Promise<Grant[]> {
    const rows = await this.db.query(
      `${selectGrants}
       WHERE subject_kind = $1 AND subject_id = $2
       ${grantOrder}`,
      [subject.kind, subject.id],
      grantRow,
    );
    return rows.map(toGrant);
  }

  async listByApp(app: string): Promise<Grant[]> {
    const rows = await this.db.query(
      `${selectGrants}
       WHERE app_identity = $1
       ${grantOrder}`,
      [app],
      grantRow,
    );
    return rows.map(toGrant);
  }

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
      `INSERT INTO "grant" (subject_kind, subject_id, app_identity, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      grantKey(grant),
      noRows,
    );
  }

  async remove(grant: Grant): Promise<void> {
    await this.db.query(
      `DELETE FROM "grant"
       WHERE subject_kind = $1
         AND subject_id = $2
         AND app_identity = $3
         AND role = $4`,
      grantKey(grant),
      noRows,
    );
  }
}
