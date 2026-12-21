import type { Action } from "../../domain/authz/authz-entity.js";
import { problemResponseSchema } from "./problem-schema.js";

const securitySchemeName = "insaeng";

export function sessionSecuritySchemesSchema(sessionCookieName: string) {
  return {
    [securitySchemeName]: {
      type: "apiKey",
      in: "cookie",
      name: sessionCookieName,
      description: "The session cookie auth sets when a person signs in",
    },
  } as const;
}

export function permissionSecuritySchema(permission: Action) {
  return [{ [securitySchemeName]: [permission] }];
}

export const unauthenticatedResponseSchema = problemResponseSchema(
  "Missing or invalid session cookie",
);
