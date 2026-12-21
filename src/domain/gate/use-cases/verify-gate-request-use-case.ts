import type { BearerVerifyRepo } from "../bearer-verify-repo.js";
import type { PrincipalRolesRepo } from "../../grants/principal-roles-repo.js";
import {
  type RedirectRule,
  safeRedirect,
} from "../../redirects/redirect-entity.js";
import type { AppsRepo } from "../../registry/apps-repo.js";
import { appIdentity } from "../../registry/registry-entity.js";
import {
  type Session,
  sessionStanding,
} from "../../sessions/session-entity.js";
import type { SessionsRepo } from "../../sessions/sessions-repo.js";
import { accessTokenClaims } from "../../tokens/token-entity.js";
import type { TokenMinterRepo } from "../token-minter-repo.js";
import {
  acceptsHtml,
  bearerToken,
  isPresentHeader,
  isSafeMethod,
  isSameOriginRequest,
  type GateDecision,
  type GateDenialReason,
  type GateOutcome,
} from "../gate-decision-entity.js";

const MINTED_TOKEN_LIFETIME_SECONDS = 300;

export interface VerifyGateRequestInput {
  readonly host: string | undefined;
  readonly method: string | undefined;
  readonly originalUrl: string | undefined;
  readonly acceptHeader: string | undefined;
  readonly authorizationHeader: string | undefined;
  readonly cookieHeader: string | undefined;
  readonly originHeader: string | undefined;
  readonly secFetchSiteHeader: string | undefined;
}

export interface LoginRedirect {
  readonly loginUrl: string;
  readonly redirectRule: RedirectRule;
}

export interface VerifyGateRequestUseCase {
  execute(input: VerifyGateRequestInput): Promise<GateDecision>;
}

export class VerifyGateRequestUseCaseImpl implements VerifyGateRequestUseCase {
  constructor(
    private readonly apps: AppsRepo,
    private readonly bearers: BearerVerifyRepo,
    private readonly sessions: SessionsRepo,
    private readonly principalRoles: PrincipalRolesRepo,
    private readonly tokenMinter: TokenMinterRepo,
    private readonly loginRedirect: LoginRedirect,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: VerifyGateRequestInput): Promise<GateDecision> {
    const app = await this.enabledAppIdentity(input.host);
    if (app === undefined) {
      return withoutCookies(deny(403, "unknown_app"));
    }
    if (isPresentHeader(input.authorizationHeader)) {
      return withoutCookies(
        await this.verifyBearer(app, input.authorizationHeader),
      );
    }
    if (isPresentHeader(input.cookieHeader)) {
      const { current, setCookies } = await this.sessions.findByCookieHeader(
        input.cookieHeader,
      );
      return { ...(await this.verifySession(app, current, input)), setCookies };
    }
    return withoutCookies(this.signInOrDeny("no_credentials", input));
  }

  private async enabledAppIdentity(
    host: string | undefined,
  ): Promise<string | undefined> {
    if (!isPresentHeader(host)) {
      return undefined;
    }
    const identity = appIdentity(host);
    const apps = await this.apps.listApps();
    return apps.some((app) => app.identity === identity && app.enabled)
      ? identity
      : undefined;
  }

  private async verifyBearer(
    app: string,
    authorizationHeader: string,
  ): Promise<GateOutcome> {
    const token = bearerToken(authorizationHeader);
    const principal =
      token === undefined
        ? undefined
        : await this.bearers.verify({ token, audience: app });
    return principal === undefined
      ? deny(401, "invalid_bearer")
      : pass(authorizationHeader);
  }

  private async verifySession(
    app: string,
    current: Session | null,
    input: VerifyGateRequestInput,
  ): Promise<GateOutcome> {
    if (current === null) {
      return this.signInOrDeny("no_live_session", input);
    }
    const standing = sessionStanding(current, this.now());
    if (standing === "banned") {
      return deny(403, "banned");
    }
    if (standing === "expired") {
      return this.signInOrDeny("no_live_session", input);
    }
    const subject = { kind: "user", id: current.user.id } as const;
    const granted = await this.principalRoles.rolesFor({ subject, app });
    if (granted === undefined || granted.roles.length === 0) {
      return deny(403, "no_role");
    }
    if (
      !isSafeMethod(input.method) &&
      !isSameOriginRequest(app, input.originHeader, input.secFetchSiteHeader)
    ) {
      return deny(403, "cross_site_request");
    }
    const token = await this.tokenMinter.mint({
      claims: accessTokenClaims(subject.id, app, granted),
      lifetimeSeconds: MINTED_TOKEN_LIFETIME_SECONDS,
    });
    return pass(`Bearer ${token}`);
  }

  private signInOrDeny(
    reason: "no_credentials" | "no_live_session",
    { acceptHeader, originalUrl }: VerifyGateRequestInput,
  ): GateOutcome {
    return acceptsHtml(acceptHeader)
      ? { outcome: "redirect", location: this.loginLocation(originalUrl) }
      : deny(401, reason);
  }

  private loginLocation(originalUrl: string | undefined): string {
    const { loginUrl, redirectRule } = this.loginRedirect;
    const location = new URL(loginUrl);
    location.searchParams.set(
      "redirect",
      safeRedirect(originalUrl, redirectRule),
    );
    return location.href;
  }
}

function withoutCookies(outcome: GateOutcome): GateDecision {
  return { ...outcome, setCookies: [] };
}

function pass(authorization: string): GateOutcome {
  return { outcome: "pass", authorization };
}

function deny(status: 401 | 403, reason: GateDenialReason): GateOutcome {
  return { outcome: "deny", status, reason };
}
