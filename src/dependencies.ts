import { fileURLToPath } from "node:url";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createAuthData, createAuthDomain } from "@insaeng/auth";
import pg from "pg";
import pino from "pino";
import type { Logger } from "pino";
import type { AppConfig } from "./app/app-config.js";
import { AuthEndpointsRoute } from "./app/http/auth-endpoints/auth-endpoints-route.js";
import { DevicesRoute } from "./app/http/devices/devices-route.js";
import { HealthRoute } from "./app/http/health/health-route.js";
import { AdminUsersRoute } from "./app/http/admin/admin-users-route.js";
import { HonoHttpServer } from "./app/http/http-server.js";
import type { HttpServer } from "./app/http/http-server.js";
import { LoginRoute } from "./app/http/login/login-route.js";
import { SessionAuthenticationMiddleware } from "./app/http/session-authentication-middleware.js";
import { SessionRoute } from "./app/http/sessions/session-route.js";
import { SignInRoute } from "./app/http/sign-in/sign-in-route.js";
import { TokensRoute } from "./app/http/tokens/tokens-route.js";
import { BetterAuthEndpointsRepo } from "./data/auth-endpoints/auth-endpoints-repo.js";
import { BetterAuthDevicesRepo } from "./data/devices/devices-repo.js";
import { BetterAuthSessionsRepo } from "./data/sessions/sessions-repo.js";
import { BetterAuthSignInRepo } from "./data/sign-in/sign-in-repo.js";
import { BetterAuthTokensRepo } from "./data/tokens/tokens-repo.js";
import { BetterAuthUsersRepo } from "./data/users/users-repo.js";
import { PostgresBetterAuthSource } from "./data/sources/better-auth/better-auth-source.js";
import { PostgresDbSource } from "./data/sources/db/db-source.js";
import { ForwardAuthEndpointUseCaseImpl } from "./domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import { ListDevicesUseCaseImpl } from "./domain/devices/use-cases/list-devices-use-case.js";
import { RevokeDeviceUseCaseImpl } from "./domain/devices/use-cases/revoke-device-use-case.js";
import { GetCurrentSessionUseCaseImpl } from "./domain/sessions/use-cases/get-current-session-use-case.js";
import { ResolveSessionCallerUseCaseImpl } from "./domain/sessions/use-cases/resolve-session-caller-use-case.js";
import { CompleteSignInUseCaseImpl } from "./domain/sign-in/use-cases/complete-sign-in-use-case.js";
import { SignOutUseCaseImpl } from "./domain/sign-in/use-cases/sign-out-use-case.js";
import { StartSignInUseCaseImpl } from "./domain/sign-in/use-cases/start-sign-in-use-case.js";
import { GetJwksUseCaseImpl } from "./domain/tokens/use-cases/get-jwks-use-case.js";
import { IssueAccessTokenUseCaseImpl } from "./domain/tokens/use-cases/issue-access-token-use-case.js";
import { BanUserUseCaseImpl } from "./domain/users/use-cases/ban-user-use-case.js";
import { BootstrapAdminsUseCaseImpl } from "./domain/users/use-cases/bootstrap-admins-use-case.js";
import type { BootstrapAdminsUseCase } from "./domain/users/use-cases/bootstrap-admins-use-case.js";
import { ListUsersUseCaseImpl } from "./domain/users/use-cases/list-users-use-case.js";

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
  const signInRepo = new BetterAuthSignInRepo(betterAuth);
  const usersRepo = new BetterAuthUsersRepo(betterAuth, db);
  const sessionsRepo = new BetterAuthSessionsRepo(betterAuth);
  const tokensRepo = new BetterAuthTokensRepo(betterAuth);
  const devicesRepo = new BetterAuthDevicesRepo(betterAuth);
  const authEndpointsRepo = new BetterAuthEndpointsRepo(betterAuth);
  const { authRepo } = createAuthData({
    keys: (header, token) => betterAuth.getVerificationKey(header, token),
    issuer: config.baseUrl,
    audience: config.baseUrl,
    authzDir,
  });

  // Domain
  const { assertCan } = createAuthDomain({ authRepo });
  const resolveSessionCaller = new ResolveSessionCallerUseCaseImpl(
    sessionsRepo,
  );
  const startSignIn = new StartSignInUseCaseImpl(signInRepo, {
    parentDomain: config.cookieDomain,
    fallback: config.baseUrl,
  });
  const completeSignIn = new CompleteSignInUseCaseImpl(signInRepo);
  const signOut = new SignOutUseCaseImpl(signInRepo);
  const bootstrapAdmins = new BootstrapAdminsUseCaseImpl(usersRepo);
  const getCurrentSession = new GetCurrentSessionUseCaseImpl(sessionsRepo);
  const getJwks = new GetJwksUseCaseImpl(tokensRepo);
  const issueAccessToken = new IssueAccessTokenUseCaseImpl(
    sessionsRepo,
    tokensRepo,
  );
  const listUsers = new ListUsersUseCaseImpl(usersRepo, assertCan);
  const banUser = new BanUserUseCaseImpl(usersRepo, assertCan);
  const listDevices = new ListDevicesUseCaseImpl(devicesRepo, assertCan);
  const revokeDevice = new RevokeDeviceUseCaseImpl(devicesRepo, assertCan);
  const forwardAuthEndpoint = new ForwardAuthEndpointUseCaseImpl(
    authEndpointsRepo,
  );

  // App
  const server: HttpServer = new HonoHttpServer({
    logger,
    authentication: new SessionAuthenticationMiddleware(resolveSessionCaller),
    publicRoutes: [
      new HealthRoute(() => db.ping()),
      new SignInRoute(startSignIn, completeSignIn, signOut),
      new LoginRoute(startSignIn),
      new SessionRoute(getCurrentSession),
      new TokensRoute(getJwks, issueAccessToken),
      new AuthEndpointsRoute(forwardAuthEndpoint),
    ],
    routes: [
      new AdminUsersRoute(listUsers, banUser),
      new DevicesRoute(listDevices, revokeDevice),
    ],
  });

  return {
    logger,
    app: server.app,
    bootstrapAdmins,
    close: () => pool.end(),
  };
}
