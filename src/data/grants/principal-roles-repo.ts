import type { PrincipalRoles } from "../../domain/grants/grant-entity.js";
import type {
  PrincipalRolesQuery,
  PrincipalRolesRepo,
} from "../../domain/grants/principal-roles-repo.js";
import type { PrincipalRolesSource } from "../sources/db/principal-roles-source.js";

export class PostgresPrincipalRolesRepo implements PrincipalRolesRepo {
  constructor(private readonly source: PrincipalRolesSource) {}

  rolesFor({
    subject,
    app,
  }: PrincipalRolesQuery): Promise<PrincipalRoles | undefined> {
    return this.source.rolesFor({
      subjectKind: subject.kind,
      subjectId: subject.id,
      app,
    });
  }
}
