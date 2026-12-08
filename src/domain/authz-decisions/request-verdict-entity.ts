import type { AuthzDenialReason } from "./authz-decision-entity.js";

export type RequestRejectionReason = AuthzDenialReason;

export type RequestVerdict =
  | { readonly verdict: "pass"; readonly authorization: string }
  | { readonly verdict: "redirect"; readonly location: string }
  | {
      readonly verdict: "reject";
      readonly status: 401 | 403;
      readonly reason: RequestRejectionReason;
    };

export function acceptsHtml(acceptHeader: string | undefined): boolean {
  return acceptHeader?.toLowerCase().includes("text/html") ?? false;
}
