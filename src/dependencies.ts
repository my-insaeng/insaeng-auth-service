import { fileURLToPath } from "node:url";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createAuth } from "@insaeng/auth";
import pg from "pg";
import pino from "pino";
import type { Logger } from "pino";
import type { AppConfig } from "./app/app-config.js";
import { BearerAuthenticationMiddleware } from "./app/http/bearer-authentication-middleware.js";
import { HealthRoute } from "./app/http/health/health-route.js";
import { HonoHttpServer } from "./app/http/http-server.js";
import type { HttpServer } from "./app/http/http-server.js";
import { LoginRoute } from "./app/http/login/login-route.js";
import { SignInRoute } from "./app/http/sign-in/sign-in-route.js";
import { BetterAuthSignInRepo } from "./data/sign-in/sign-in-repo.js";
import { BetterAuthUsersRepo } from "./data/users/users-repo.js";
import { PostgresBetterAuthSource } from "./data/sources/better-auth/better-auth-source.js";
import { PostgresDbSource } from "./data/sources/db/db-source.js";
import { StartSignInUseCaseImpl } from "./domain/sign-in/use-cases/start-sign-in-use-case.js";
import { normalizeEmail } from "./domain/users/user-entity.js";
import { BootstrapAdminsUseCaseImpl } from "./domain/users/use-cases/bootstrap-admins-use-case.js";
import type { BootstrapAdminsUseCase } from "./domain/users/use-cases/bootstrap-admins-use-case.js";

const authzDir = fileURLToPath(new URL("../authz", import.meta.url));

export interface Dependencies {
  logger: Logger;
  app: OpenAPIHono;
  bootstrapAdmins: BootstrapAdminsUseCase;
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

  const bootstrapAdminEmails = new Set(
    config.bootstrapAdminEmails.map(normalizeEmail),
  );

  // Data
  const db = new PostgresDbSource({ pool });
  const betterAuth = new PostgresBetterAuthSource({
    pool,
    baseUrl: config.baseUrl,
    secret: config.betterAuthSecret,
    googleClientId: config.googleClientId,
    googleClientSecret: config.googleClientSecret,
    cookieDomain: config.cookieDomain,
    onUserCreated: async ({ email }) => {
      if (!bootstrapAdminEmails.has(normalizeEmail(email))) {
        return;
      }
      try {
        const { promoted } = await bootstrapAdmins.execute({ emails: [email] });
        logger.info({ promoted }, "promoted bootstrap admins on sign-up");
      } catch (err) {
        logger.error({ err }, "bootstrap admin promotion on sign-up failed");
      }
    },
  });
  const signInRepo = new BetterAuthSignInRepo(betterAuth);
  const usersRepo = new BetterAuthUsersRepo(betterAuth);

  // Domain
  const startSignIn = new StartSignInUseCaseImpl(signInRepo, {
    parentDomain: config.cookieDomain,
    fallback: config.baseUrl,
  });
  const bootstrapAdmins = new BootstrapAdminsUseCaseImpl(usersRepo);

  // App
  const server: HttpServer = new HonoHttpServer({
    logger,
    authentication: new BearerAuthenticationMiddleware(auth.verifyAccessToken),
    publicRoutes: [
      new HealthRoute(() => db.ping()),
      new SignInRoute(startSignIn),
      new LoginRoute(startSignIn),
    ],
  });

  return {
    logger,
    app: server.app,
    bootstrapAdmins,
    close: () => pool.end(),
  };
}
