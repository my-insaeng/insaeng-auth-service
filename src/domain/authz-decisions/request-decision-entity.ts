import type { AuthzDenialReason } from "./authz-decision-entity.js";

export type RequestDenialReason = AuthzDenialReason | "cross_site_request";

export type RequestDecision =
  | { readonly outcome: "pass"; readonly authorization: string }
  | { readonly outcome: "redirect"; readonly location: string }
  | {
      readonly outcome: "deny";
      readonly status: 401 | 403;
      readonly reason: RequestDenialReason;
    };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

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
