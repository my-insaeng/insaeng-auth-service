import { fileURLToPath } from "node:url";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createAuth } from "@insaeng/auth";
import pino from "pino";
import type { Logger } from "pino";
import type { AppConfig } from "./app/app-config.js";
import { BearerAuthenticationMiddleware } from "./app/http/bearer-authentication-middleware.js";
import { HealthRoute } from "./app/http/health/health-route.js";
import { HonoHttpServer } from "./app/http/http-server.js";
import type { HttpServer } from "./app/http/http-server.js";
import { PostgresDbSource } from "./data/sources/db/db-source.js";

const authzDir = fileURLToPath(new URL("../authz", import.meta.url));

export interface Dependencies {
  logger: Logger;
  app: OpenAPIHono;
  close: () => Promise<void>;
}

export function createDependencies(config: AppConfig): Dependencies {
  // External
  const logger = pino({ level: config.logLevel });
  const auth = createAuth({
    jwksUrl: config.authJwksUrl,
    issuer: config.authIssuer,
    audience: config.authAudience,
    authzDir,
  });

  // Data
  const db = new PostgresDbSource({ databaseUrl: config.databaseUrl, logger });

  // Domain

  // App
  const server: HttpServer = new HonoHttpServer({
    logger,
    authentication: new BearerAuthenticationMiddleware(auth.verifyAccessToken),
    publicRoutes: [new HealthRoute(() => db.ping())],
  });

  return { logger, app: server.app, close: () => db.close() };
}
