export type GateDenialReason =
  | "unknown_app"
  | "no_credentials"
  | "invalid_bearer"
  | "no_live_session"
  | "banned"
  | "no_role"
  | "cross_site_request";

export type GateOutcome =
  | { readonly outcome: "pass"; readonly authorization: string }
  | { readonly outcome: "redirect"; readonly location: string }
  | {
      readonly outcome: "deny";
      readonly status: 401 | 403;
      readonly reason: GateDenialReason;
    };

export type GateDecision = GateOutcome & {
  readonly setCookies: readonly string[];
};

const BEARER_AUTHORIZATION = /^Bearer +(\S+) *$/i;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function bearerToken(authorizationHeader: string): string | undefined {
  return BEARER_AUTHORIZATION.exec(authorizationHeader.trim())?.[1];
}

export function isPresentHeader(header: string | undefined): header is string {
  return header !== undefined && header.trim() !== "";
}

export function isSafeMethod(method: string | undefined): boolean {
  return method !== undefined && SAFE_METHODS.has(method.trim().toUpperCase());
}

export function isSameOriginRequest(
  app: string,
  originHeader: string | undefined,
  secFetchSiteHeader: string | undefined,
): boolean {
  return (
    originHeader?.trim().toLowerCase() === app ||
    secFetchSiteHeader?.trim().toLowerCase() === "same-origin"
  );
}

export function acceptsHtml(acceptHeader: string | undefined): boolean {
  return acceptHeader?.toLowerCase().includes("text/html") ?? false;
}
