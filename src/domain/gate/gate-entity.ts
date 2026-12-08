import type { Principal } from "@insaeng/auth/domain";

export type GateCredential = "bearer" | "session";

export type GateRejection =
  | "unknown_app"
  | "no_credentials"
  | "invalid_bearer"
  | "no_live_session"
  | "banned"
  | "no_role";

export type GateCaller =
  | {
      readonly outcome: "allowed";
      readonly app: string;
      readonly credential: GateCredential;
      readonly principal: Principal;
    }
  | { readonly outcome: "rejected"; readonly reason: GateRejection };

const BEARER_AUTHORIZATION = /^Bearer +(\S+) *$/i;

export function bearerToken(authorizationHeader: string): string | undefined {
  return BEARER_AUTHORIZATION.exec(authorizationHeader.trim())?.[1];
}

export function isPresentHeader(header: string | undefined): header is string {
  return header !== undefined && header.trim() !== "";
}
