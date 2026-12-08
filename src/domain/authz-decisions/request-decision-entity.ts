import type { AuthzDenialReason } from "./authz-decision-entity.js";

export type RequestDenialReason = AuthzDenialReason;

export type RequestDecision =
  | { readonly outcome: "pass"; readonly authorization: string }
  | { readonly outcome: "redirect"; readonly location: string }
  | {
      readonly outcome: "deny";
      readonly status: 401 | 403;
      readonly reason: RequestDenialReason;
    };

export function acceptsHtml(acceptHeader: string | undefined): boolean {
  return acceptHeader?.toLowerCase().includes("text/html") ?? false;
}
