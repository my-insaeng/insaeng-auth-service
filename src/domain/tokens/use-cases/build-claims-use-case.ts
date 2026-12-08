import type { GrantSubject } from "../../grants/grant-entity.js";
import type { PrincipalRolesRepo } from "../../grants/principal-roles-repo.js";
import type { AccessTokenClaims } from "../token-entity.js";

export interface BuildClaimsInput {
  readonly subject: GrantSubject;
  readonly app: string;
  readonly clientId?: string;
}

export interface BuildClaimsUseCase {
  execute(input: BuildClaimsInput): Promise<AccessTokenClaims | undefined>;
}

export class BuildClaimsUseCaseImpl implements BuildClaimsUseCase {
  constructor(private readonly principalRoles: PrincipalRolesRepo) {}

  async execute({
    subject,
    app,
    clientId,
  }: BuildClaimsInput): Promise<AccessTokenClaims | undefined> {
    const granted = await this.principalRoles.rolesFor({ subject, app });
    if (granted === undefined) {
      return undefined;
    }
    return {
      sub: subject.id,
      aud: app,
      ...granted,
      ...(clientId !== undefined && { client_id: clientId }),
    };
  }
}
