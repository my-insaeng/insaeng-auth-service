import {
  type RedirectRule,
  safeRedirect,
} from "../../redirects/redirect-entity.js";
import {
  isPresentHeader,
  type AuthzDenialReason,
} from "../authz-decision-entity.js";
import {
  acceptsHtml,
  type RequestRejectionReason,
  type RequestVerdict,
} from "../request-verdict-entity.js";
import type { DecideAuthzUseCase } from "./decide-authz-use-case.js";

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
  execute(input: VerifyRequestInput): Promise<RequestVerdict>;
}

export class VerifyRequestUseCaseImpl implements VerifyRequestUseCase {
  constructor(
    private readonly decideAuthz: DecideAuthzUseCase,
    private readonly loginRedirect: LoginRedirect,
  ) {}

  async execute(input: VerifyRequestInput): Promise<RequestVerdict> {
    const decision = await this.decideAuthz.execute(input);
    if (decision.outcome === "deny") {
      return this.deny(decision.reason, input);
    }
    if (decision.credential === "session") {
      throw new Error("Session pass-through is not supported yet");
    }
    return isPresentHeader(input.authorizationHeader)
      ? pass(input.authorizationHeader)
      : reject(401, "invalid_bearer");
  }

  private deny(
    reason: AuthzDenialReason,
    { acceptHeader, originalUrl }: VerifyRequestInput,
  ): RequestVerdict {
    switch (reason) {
      case "no_credentials":
      case "no_live_session":
        return acceptsHtml(acceptHeader)
          ? { verdict: "redirect", location: this.loginLocation(originalUrl) }
          : reject(401, reason);
      case "invalid_bearer":
        return reject(401, reason);
      case "unknown_app":
      case "banned":
      case "no_role":
        return reject(403, reason);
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

function pass(authorization: string): RequestVerdict {
  return { verdict: "pass", authorization };
}

function reject(
  status: 401 | 403,
  reason: RequestRejectionReason,
): RequestVerdict {
  return { verdict: "reject", status, reason };
}
