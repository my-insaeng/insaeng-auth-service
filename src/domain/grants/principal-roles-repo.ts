import type { GrantSubject, PrincipalRoles } from "./grant-entity.js";

export interface PrincipalRolesQuery {
  readonly subject: GrantSubject;
  readonly app: string;
}

export interface PrincipalRolesRepo {
  rolesFor(query: PrincipalRolesQuery): Promise<PrincipalRoles | undefined>;
}
