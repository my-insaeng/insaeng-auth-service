import type { GrantSubject } from "../../grants/grant-entity.js";
import type { RolesForPrincipalUseCase } from "../../grants/use-cases/roles-for-principal-use-case.js";
import type { UsersRepo } from "../../users/users-repo.js";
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
  constructor(
    private readonly rolesForPrincipal: RolesForPrincipalUseCase,
    private readonly users: UsersRepo,
  ) {}

  async execute({
    subject,
    app,
    clientId,
  }: BuildClaimsInput): Promise<AccessTokenClaims | undefined> {
    const clientIdClaim = clientId === undefined ? {} : { client_id: clientId };
    if (subject.kind === "client") {
      const roles = await this.rolesOn(subject, app);
      return { sub: subject.id, aud: app, roles, ...clientIdClaim };
    }
    const user = await this.users.findById(subject.id);
    if (user === undefined || user.banned) {
      return undefined;
    }
    const roles = await this.rolesOn(subject, app);
    return {
      sub: user.id,
      aud: app,
      roles,
      email: user.email,
      name: user.name,
      ...clientIdClaim,
    };
  }

  private async rolesOn(subject: GrantSubject, app: string): Promise<string[]> {
    const { roles } = await this.rolesForPrincipal.execute({ subject, app });
    return roles;
  }
}
