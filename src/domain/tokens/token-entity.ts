import type { PrincipalRoles } from "../grants/grant-entity.js";

export interface AccessTokenClaims {
  readonly sub: string;
  readonly aud: string;
  readonly roles: readonly string[];
  readonly email?: string;
  readonly name?: string;
  readonly client_id?: string;
}

export function accessTokenClaims(
  subjectId: string,
  app: string,
  granted: PrincipalRoles,
): AccessTokenClaims {
  return { sub: subjectId, aud: app, ...granted };
}
