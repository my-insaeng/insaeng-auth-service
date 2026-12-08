import {
  type RedirectRule,
  safeRedirect,
} from "../../redirects/redirect-entity.js";
import type { TokenMinterRepo } from "../../tokens/token-minter-repo.js";
import type { BuildClaimsUseCase } from "../../tokens/use-cases/build-claims-use-case.js";
import {
  isPresentHeader,
  type AuthzDenialReason,
} from "../authz-decision-entity.js";
import {
  acceptsHtml,
  isSafeMethod,
  isSameOriginRequest,
  type RequestDenialReason,
  type RequestDecision,
} from "../request-decision-entity.js";
import type { DecideAuthzUseCase } from "./decide-authz-use-case.js";

const MINTED_TOKEN_LIFETIME_SECONDS = 300;

export interface VerifyRequestInput {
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

export interface VerifyRequestUseCase {
  execute(input: VerifyRequestInput): Promise<RequestDecision>;
}

export class VerifyRequestUseCaseImpl implements VerifyRequestUseCase {
  constructor(
    private readonly decideAuthz: DecideAuthzUseCase,
    private readonly buildClaims: BuildClaimsUseCase,
    private readonly tokenMinter: TokenMinterRepo,
    private readonly loginRedirect: LoginRedirect,
  ) {}

  async execute(input: VerifyRequestInput): Promise<RequestDecision> {
    const decision = await this.decideAuthz.execute(input);
    if (decision.outcome === "deny") {
      return this.denialDecision(decision.reason, input);
    }
    if (decision.credential === "bearer") {
      return isPresentHeader(input.authorizationHeader)
        ? pass(input.authorizationHeader)
        : deny(401, "invalid_bearer");
    }
    if (
      !isSafeMethod(input.method) &&
      !isSameOriginRequest(
        decision.app,
        input.originHeader,
        input.secFetchSiteHeader,
      )
    ) {
      return deny(403, "cross_site_request");
    }
    return this.passSession(decision.app, decision.principal.id, input);
  }

  private async passSession(
    app: string,
    userId: string,
    input: VerifyRequestInput,
  ): Promise<RequestDecision> {
    const claims = await this.buildClaims.execute({
      subject: { kind: "user", id: userId },
      app,
    });
    if (claims === undefined) {
      return this.denialDecision("no_live_session", input);
    }
    const token = await this.tokenMinter.mint({
      claims,
      lifetimeSeconds: MINTED_TOKEN_LIFETIME_SECONDS,
    });
    return pass(`Bearer ${token}`);
  }

  private denialDecision(
    reason: AuthzDenialReason,
    { acceptHeader, originalUrl }: VerifyRequestInput,
  ): RequestDecision {
    switch (reason) {
      case "no_credentials":
      case "no_live_session":
        return acceptsHtml(acceptHeader)
          ? { outcome: "redirect", location: this.loginLocation(originalUrl) }
          : deny(401, reason);
      case "invalid_bearer":
        return deny(401, reason);
      case "unknown_app":
      case "banned":
      case "no_role":
        return deny(403, reason);
    }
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

function pass(authorization: string): RequestDecision {
  return { outcome: "pass", authorization };
}

function deny(status: 401 | 403, reason: RequestDenialReason): RequestDecision {
  return { outcome: "deny", status, reason };
}
