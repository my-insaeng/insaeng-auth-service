import { fileURLToPath } from "node:url";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createAuth } from "@insaeng/auth";
import pg from "pg";
import pino from "pino";
import type { Logger } from "pino";
import type { AppConfig } from "./app/app-config.js";
import { BearerAuthenticationMiddleware } from "./app/http/bearer-authentication-middleware.js";
import { BetterAuthRoute } from "./app/http/better-auth/better-auth-route.js";
import { HealthRoute } from "./app/http/health/health-route.js";
import { HonoHttpServer } from "./app/http/http-server.js";
import type { HttpServer } from "./app/http/http-server.js";
import { BetterAuthEndpointsRepo } from "./data/auth-endpoints/auth-endpoints-repo.js";
import { PostgresBetterAuthSource } from "./data/sources/better-auth/better-auth-source.js";
import { PostgresDbSource } from "./data/sources/db/db-source.js";
import { HandleAuthRequestUseCaseImpl } from "./domain/auth-endpoints/use-cases/handle-auth-request-use-case.js";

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
  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  pool.on("error", (err) => {
    logger.warn({ err }, "idle database client failed");
  });

  // Data
  const db = new PostgresDbSource({ pool });
  const betterAuth = new PostgresBetterAuthSource({
    pool,
    baseUrl: config.baseUrl,
    secret: config.betterAuthSecret,
    googleClientId: config.googleClientId,
    googleClientSecret: config.googleClientSecret,
    cookieDomain: config.cookieDomain,
  });
  const authEndpointsRepo = new BetterAuthEndpointsRepo(betterAuth);

  // Domain
  const handleAuthRequest = new HandleAuthRequestUseCaseImpl(authEndpointsRepo);

  // App
  const server: HttpServer = new HonoHttpServer({
    logger,
    authentication: new BearerAuthenticationMiddleware(auth.verifyAccessToken),
    publicRoutes: [
      new HealthRoute(() => db.ping()),
      new BetterAuthRoute(handleAuthRequest),
    ],
  });

  return { logger, app: server.app, close: () => pool.end() };
}
