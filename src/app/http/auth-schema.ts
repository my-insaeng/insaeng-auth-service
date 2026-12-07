import type { Action } from "../../domain/authz/authz-entity.js";
import { problemResponseSchema } from "./problem-schema.js";

const securitySchemeName = "insaeng";

export const bearerSecuritySchemesSchema = {
  [securitySchemeName]: {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description: "An access token from the insaeng auth service",
  },
} as const;

export function permissionSecuritySchema(permission: Action) {
  return [{ [securitySchemeName]: [permission] }];
}

export const unauthenticatedResponseSchema = problemResponseSchema(
  "Missing or invalid bearer access token",
);
