import { z } from "zod";
import type { AppRole } from "../../domain/registry/registry-entity.js";
import type { DbSource } from "../sources/db/db-source.js";

export interface AppRolesRepo {
  listByApp(appIdentity: string): Promise<AppRole[]>;
  listAll(): Promise<Map<string, AppRole[]>>;
  replaceForApp(appIdentity: string, roles: readonly AppRole[]): Promise<void>;
}

const appRoleRow = z.object({
  app_identity: z.string(),
  name: z.string(),
  description: z.string(),
});

type AppRoleRow = z.infer<typeof appRoleRow>;

const noRows = z.never();

function toAppRole(row: AppRoleRow): AppRole {
  return { name: row.name, description: row.description };
}

export class PostgresAppRolesRepo implements AppRolesRepo {
  constructor(private readonly db: DbSource) {}

  async listByApp(appIdentity: string): Promise<AppRole[]> {
    const rows = await this.db.query(
      `SELECT app_identity, name, description
       FROM app_role
       WHERE app_identity = $1
       ORDER BY name`,
      [appIdentity],
      appRoleRow,
    );
    return rows.map(toAppRole);
  }

  async listAll(): Promise<Map<string, AppRole[]>> {
    const rows = await this.db.query(
      `SELECT app_identity, name, description
       FROM app_role
       ORDER BY app_identity, name`,
      [],
      appRoleRow,
    );
    const rolesByApp = new Map<string, AppRole[]>();
    for (const row of rows) {
      const roles = rolesByApp.get(row.app_identity) ?? [];
      roles.push(toAppRole(row));
      rolesByApp.set(row.app_identity, roles);
    }
    return rolesByApp;
  }

  async replaceForApp(
    appIdentity: string,
    roles: readonly AppRole[],
  ): Promise<void> {
    await this.db.query(
      `WITH removed AS (
         DELETE FROM app_role
         WHERE app_identity = $1 AND name <> ALL ($2::text[])
       )
       INSERT INTO app_role (app_identity, name, description)
       SELECT $1, incoming.name, incoming.description
       FROM unnest($2::text[], $3::text[]) AS incoming (name, description)
       ON CONFLICT (app_identity, name)
       DO UPDATE SET description = EXCLUDED.description
       WHERE app_role.description IS DISTINCT FROM EXCLUDED.description`,
      [
        appIdentity,
        roles.map((role) => role.name),
        roles.map((role) => role.description),
      ],
      noRows,
    );
  }
}
