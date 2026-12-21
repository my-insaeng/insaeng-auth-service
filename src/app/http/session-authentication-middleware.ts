import type { OpenAPIHono } from "@hono/zod-openapi";
import { Unauthenticated } from "@insaeng/auth/domain";
import type { AuthEnv } from "@insaeng/auth/hono";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { ResolveSessionCallerUseCase } from "../../domain/sessions/use-cases/resolve-session-caller-use-case.js";
import { sessionSecuritySchemesSchema } from "./auth-schema.js";
import type { HttpAuthentication } from "./http-server.js";

const methods = [
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
] as const;

function findRoutesWithoutPermission(features: OpenAPIHono): string[] {
  const document = features.getOpenAPI31Document({
    openapi: "3.1.0",
    info: { title: "routes", version: "0.0.0" },
  });
  return Object.entries(document.paths ?? {}).flatMap(([path, item]) =>
    methods
      .filter((method) => {
        const operation = item[method];
        return operation !== undefined && !operation.security?.length;
      })
      .map((method) => `${method.toUpperCase()} ${path}`),
  );
}

export class SessionAuthenticationMiddleware implements HttpAuthentication {
  readonly securitySchemes: HttpAuthentication["securitySchemes"];

  constructor(
    private readonly resolveSessionCaller: ResolveSessionCallerUseCase,
    sessionCookieName: string,
  ) {
    this.securitySchemes = sessionSecuritySchemesSchema(sessionCookieName);
  }

  middleware(features: OpenAPIHono): MiddlewareHandler {
    const routesWithoutPermission = findRoutesWithoutPermission(features);
    if (routesWithoutPermission.length > 0) {
      throw new Error(
        `Every feature route must declare its permission; missing on ${routesWithoutPermission.join(", ")}`,
      );
    }
    return createMiddleware<AuthEnv>(async (c, next) => {
      const { caller, setCookies } = await this.resolveSessionCaller.execute(
        c.req.header("Cookie"),
      );
      for (const cookie of setCookies) {
        c.header("Set-Cookie", cookie, { append: true });
      }
      if (caller === undefined) {
        throw new Unauthenticated();
      }
      c.set("principal", caller);
      await next();
    });
  }
}
