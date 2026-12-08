import type { Principal } from "@insaeng/auth/domain";

export type AuthzCredential = "bearer" | "session";

export type AuthzDenialReason =
  | "unknown_app"
  | "no_credentials"
  | "invalid_bearer"
  | "no_live_session"
  | "banned"
  | "no_role";

export type AuthzDecision =
  | {
      readonly outcome: "allow";
      readonly app: string;
      readonly credential: AuthzCredential;
      readonly principal: Principal;
    }
  | { readonly outcome: "deny"; readonly reason: AuthzDenialReason };

export type RequestVerdict =
  | { readonly verdict: "pass"; readonly authorization: string }
  | { readonly verdict: "redirect"; readonly location: string }
  | {
      readonly verdict: "reject";
      readonly status: 401 | 403;
      readonly reason: AuthzDenialReason;
    };

const BEARER_AUTHORIZATION = /^Bearer +(\S+) *$/i;

export function bearerToken(authorizationHeader: string): string | undefined {
  return BEARER_AUTHORIZATION.exec(authorizationHeader.trim())?.[1];
}

export function isPresentHeader(header: string | undefined): header is string {
  return header !== undefined && header.trim() !== "";
}

export function acceptsHtml(acceptHeader: string | undefined): boolean {
  return acceptHeader?.toLowerCase().includes("text/html") ?? false;
}
