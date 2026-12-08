import { z } from "zod";
import type { PrincipalRoles } from "../../domain/grants/grant-entity.js";
import type {
  PrincipalRolesQuery,
  PrincipalRolesRepo,
} from "../../domain/grants/principal-roles-repo.js";
import type { DbSource } from "../sources/db/db-source.js";

const userGrants = `
  SELECT app_identity AS app, role
  FROM "grant"
  WHERE subject_kind = 'user' AND subject_id = $1`;

const clientGrants = `
  SELECT client_grant ->> 'app' AS app, role
  FROM "oauthClient" AS client
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE jsonb_typeof(client.metadata -> 'grants')
      WHEN 'array' THEN client.metadata -> 'grants'
      ELSE '[]'::jsonb
    END
  ) AS client_grant
  CROSS JOIN LATERAL jsonb_array_elements_text(
    CASE jsonb_typeof(client_grant -> 'roles')
      WHEN 'array' THEN client_grant -> 'roles'
      ELSE '[]'::jsonb
    END
  ) AS role
  WHERE client."clientId" = $1 AND client.disabled IS NOT TRUE`;

function definedRolesOn(grants: string): string {
  return `ARRAY(
    SELECT DISTINCT app_role.name
    FROM (${grants}) AS granted
    JOIN app_role
      ON app_role.app_identity = granted.app AND app_role.name = granted.role
    JOIN "oauthResource" AS app
      ON app.identifier = granted.app AND app.disabled IS NOT TRUE
    WHERE granted.app = $2
    ORDER BY app_role.name
  )`;
}

const userRolesRow = z.object({
  roles: z.array(z.string()),
  email: z.string(),
  name: z.string(),
});

const clientRolesRow = z.object({ roles: z.array(z.string()) });

export class PostgresPrincipalRolesRepo implements PrincipalRolesRepo {
  constructor(private readonly db: DbSource) {}

  async rolesFor({
    subject,
    app,
  }: PrincipalRolesQuery): Promise<PrincipalRoles | undefined> {
    if (subject.kind === "client") {
      const [row] = await this.db.query(
        `SELECT ${definedRolesOn(clientGrants)} AS roles`,
        [subject.id, app],
        clientRolesRow,
      );
      return row;
    }
    const [row] = await this.db.query(
      `SELECT ${definedRolesOn(userGrants)} AS roles, email, name
       FROM "user"
       WHERE id = $1
         AND (banned IS NOT TRUE OR "banExpires" <= now())`,
      [subject.id, app],
      userRolesRow,
    );
    return row;
  }
}
