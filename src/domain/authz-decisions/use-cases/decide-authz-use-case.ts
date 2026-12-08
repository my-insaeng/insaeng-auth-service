import type { Principal } from "@insaeng/auth/domain";
import type { PrincipalRolesRepo } from "../../grants/principal-roles-repo.js";
import { appIdentity } from "../../registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../registry/registry-store-repo.js";
import { sessionStanding } from "../../sessions/session-entity.js";
import type { SessionsRepo } from "../../sessions/sessions-repo.js";
import type { BearerVerifyRepo } from "../bearer-verify-repo.js";
import {
  bearerToken,
  isPresentHeader,
  type AuthzCredential,
  type AuthzDecision,
  type AuthzDenialReason,
} from "../authz-decision-entity.js";

export interface DecideAuthzInput {
  readonly host: string | undefined;
  readonly authorizationHeader: string | undefined;
  readonly cookieHeader: string | undefined;
}

export interface DecideAuthzUseCase {
  execute(input: DecideAuthzInput): Promise<AuthzDecision>;
}

export class DecideAuthzUseCaseImpl implements DecideAuthzUseCase {
  constructor(
    private readonly registry: RegistryStoreRepo,
    private readonly bearers: BearerVerifyRepo,
    private readonly sessions: SessionsRepo,
    private readonly principalRoles: PrincipalRolesRepo,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute({
    host,
    authorizationHeader,
    cookieHeader,
  }: DecideAuthzInput): Promise<AuthzDecision> {
    const app = await this.enabledAppIdentity(host);
    if (app === undefined) {
      return deny("unknown_app");
    }
    if (isPresentHeader(authorizationHeader)) {
      return this.decideBearer(app, authorizationHeader);
    }
    if (isPresentHeader(cookieHeader)) {
      return this.decideSession(app, cookieHeader);
    }
    return deny("no_credentials");
  }

  private async enabledAppIdentity(
    host: string | undefined,
  ): Promise<string | undefined> {
    if (!isPresentHeader(host)) {
      return undefined;
    }
    const identity = appIdentity(host);
    const apps = await this.registry.listApps();
    return apps.some((app) => app.identity === identity && app.enabled)
      ? identity
      : undefined;
  }

  private async decideBearer(
    app: string,
    authorizationHeader: string,
  ): Promise<AuthzDecision> {
    const token = bearerToken(authorizationHeader);
    const principal =
      token === undefined
        ? undefined
        : await this.bearers.verify({ token, audience: app });
    return principal === undefined
      ? deny("invalid_bearer")
      : allow(app, "bearer", principal);
  }

  private async decideSession(
    app: string,
    cookieHeader: string,
  ): Promise<AuthzDecision> {
    const { current } = await this.sessions.findByCookieHeader(cookieHeader);
    if (current === null) {
      return deny("no_live_session");
    }
    const standing = sessionStanding(current, this.now());
    if (standing !== "live") {
      return deny(standing === "banned" ? "banned" : "no_live_session");
    }
    const { user } = current;
    const granted = await this.principalRoles.rolesFor({
      subject: { kind: "user", id: user.id },
      app,
    });
    if (granted === undefined || granted.roles.length === 0) {
      return deny("no_role");
    }
    return allow(app, "session", {
      kind: "user",
      id: user.id,
      roles: [...granted.roles],
      email: user.email,
      name: user.name,
    });
  }
}

function allow(
  app: string,
  credential: AuthzCredential,
  principal: Principal,
): AuthzDecision {
  return { outcome: "allow", app, credential, principal };
}

function deny(reason: AuthzDenialReason): AuthzDecision {
  return { outcome: "deny", reason };
}
