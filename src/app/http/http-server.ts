import { OpenAPIHono } from "@hono/zod-openapi";
import { Forbidden, Unauthenticated } from "@insaeng/auth/domain";
import { authErrorHandler } from "@insaeng/auth/hono";
import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { SecuritySchemeObject } from "openapi3-ts/oas31";
import type { Logger } from "pino";
import {
  problemErrorHandler,
  validationErrorHandler,
} from "./problem-error-handler.js";

const apiInfo = {
  title: "insaeng-service-template",
  version: "0.1.0",
} as const;

export interface HttpRoute {
  register(app: OpenAPIHono): void;
}

export interface HttpAuthentication {
  readonly securitySchemes: Readonly<Record<string, SecuritySchemeObject>>;
  middleware(features: OpenAPIHono): MiddlewareHandler;
}

export interface HttpServer {
  readonly app: OpenAPIHono;
}

export interface HonoHttpServerDeps {
  logger: Logger;
  authentication: HttpAuthentication;
  publicRoutes: readonly HttpRoute[];
  routes?: readonly HttpRoute[];
}

export class HonoHttpServer implements HttpServer {
  readonly app = new OpenAPIHono({ defaultHook: validationErrorHandler });
  private readonly features = new OpenAPIHono({
    defaultHook: validationErrorHandler,
  });
  private readonly logger: Logger;

  constructor({
    logger,
    authentication,
    publicRoutes,
    routes = [],
  }: HonoHttpServerDeps) {
    this.logger = logger;

    this.app.use(async (c, next) => {
      const startedAt = performance.now();
      await next();
      this.logger.info(
        {
          method: c.req.method,
          path: c.req.path,
          status: c.res.status,
          durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
        },
        "request",
      );
    });

    for (const route of publicRoutes) {
      route.register(this.app);
    }
    this.app.doc31("/openapi.json", {
      openapi: "3.1.0",
      info: apiInfo,
    });
    for (const [name, scheme] of Object.entries(
      authentication.securitySchemes,
    )) {
      this.app.openAPIRegistry.registerComponent(
        "securitySchemes",
        name,
        scheme,
      );
    }

    for (const route of routes) {
      route.register(this.features);
    }
    this.app.use(authentication.middleware(this.features));
    this.app.route("/", this.features);

    this.app.notFound((c) =>
      problemErrorHandler(
        new HTTPException(404, {
          message: `No route for ${c.req.method} ${c.req.path}`,
        }),
        c,
      ),
    );

    this.app.onError((error, c) => {
      if (error instanceof Forbidden || error instanceof Unauthenticated) {
        return authErrorHandler(error, c);
      }
      const response = problemErrorHandler(error, c);
      if (response.status >= 500) {
        this.logger.error(
          { err: error, method: c.req.method, path: c.req.path },
          "unhandled error",
        );
      }
      return response;
    });
  }
}
