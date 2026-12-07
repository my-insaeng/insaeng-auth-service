import type { OpenAPIHono } from "@hono/zod-openapi";
import type { VerifyAccessTokenUseCase } from "@insaeng/auth/domain";
import { createAuthMiddleware } from "@insaeng/auth/hono";
import type { MiddlewareHandler } from "hono";
import { bearerSecuritySchemesSchema } from "./auth-schema.js";
import type { HttpAuthentication } from "./http-server.js";

export class BearerAuthenticationMiddleware implements HttpAuthentication {
  readonly securitySchemes = bearerSecuritySchemesSchema;

  constructor(private readonly verifyAccessToken: VerifyAccessTokenUseCase) {}

  middleware(features: OpenAPIHono): MiddlewareHandler {
    return createAuthMiddleware({
      app: features,
      verifyAccessToken: this.verifyAccessToken,
    });
  }
}
