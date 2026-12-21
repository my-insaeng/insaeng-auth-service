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
import { AdminGrantsRoute } from "./app/http/admin/admin-grants-route.js";
import { AdminUsersRoute } from "./app/http/admin/admin-users-route.js";
import { HonoHttpServer } from "./app/http/http-server.js";
import type { HttpServer } from "./app/http/http-server.js";
import { LoginRoute } from "./app/http/login/login-route.js";
import { SessionAuthenticationMiddleware } from "./app/http/session-authentication-middleware.js";
import { SignInRoute } from "./app/http/sign-in/sign-in-route.js";
import { VerifyRoute } from "./app/http/verify/verify-route.js";
import { WellKnownRoute } from "./app/http/well-known/well-known-route.js";
import { BetterAuthEndpointsRepo } from "./data/auth-endpoints/auth-endpoints-repo.js";
import { LocalBearerVerifyRepo } from "./data/authz-decisions/bearer-verify-repo.js";
import { BetterAuthDevicesRepo } from "./data/devices/devices-repo.js";
import { PostgresGrantsRepo } from "./data/grants/grants-repo.js";
import { PostgresPrincipalRolesRepo } from "./data/grants/principal-roles-repo.js";
import { FileDeclaredRegistryRepo } from "./data/registry/file-declared-registry-repo.js";
import { SnapshotAppsRepo } from "./data/registry/apps-repo.js";
import { ProviderRegistryStoreRepo } from "./data/registry/registry-store-repo.js";
import { BetterAuthSessionsRepo } from "./data/sessions/sessions-repo.js";
import { BetterAuthSignInRepo } from "./data/sign-in/sign-in-repo.js";
import { BetterAuthTokenMinterRepo } from "./data/tokens/token-minter-repo.js";
import { BetterAuthUsersRepo } from "./data/users/users-repo.js";
import { PostgresBetterAuthHttpSource } from "./data/sources/better-auth/better-auth-http-source.js";
import { PostgresBetterAuthInstanceSource } from "./data/sources/better-auth/better-auth-instance-source.js";
import { PostgresBetterAuthDevicesSource } from "./data/sources/better-auth/better-auth-devices-source.js";
import { PostgresBetterAuthKeysSource } from "./data/sources/better-auth/better-auth-keys-source.js";
import { PostgresBetterAuthRegistrySource } from "./data/sources/better-auth/better-auth-registry-source.js";
import { PostgresBetterAuthSignInSource } from "./data/sources/better-auth/better-auth-sign-in-source.js";
import { PostgresBetterAuthTokenSignerSource } from "./data/sources/better-auth/better-auth-token-signer-source.js";
import { PostgresBetterAuthUsersSource } from "./data/sources/better-auth/better-auth-users-source.js";
import { PostgresDbSource } from "./data/sources/db/db-source.js";
import { PostgresPrincipalRolesSource } from "./data/sources/db/principal-roles-source.js";
import { FsJsonFileSource } from "./data/sources/file/json-file-source.js";
import { ForwardAuthEndpointUseCaseImpl } from "./domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import { ListAuthEndpointsUseCaseImpl } from "./domain/auth-endpoints/use-cases/list-auth-endpoints-use-case.js";
import { GetDiscoveryMetadataUseCaseImpl } from "./domain/auth-endpoints/use-cases/get-discovery-metadata-use-case.js";
import { ListDevicesUseCaseImpl } from "./domain/devices/use-cases/list-devices-use-case.js";
import { RevokeDeviceUseCaseImpl } from "./domain/devices/use-cases/revoke-device-use-case.js";
import { VerifyGateRequestUseCaseImpl } from "./domain/gate/use-cases/verify-gate-request-use-case.js";
import { GrantRoleUseCaseImpl } from "./domain/grants/use-cases/grant-role-use-case.js";
import { ListGrantsUseCaseImpl } from "./domain/grants/use-cases/list-grants-use-case.js";
import { RevokeRoleUseCaseImpl } from "./domain/grants/use-cases/revoke-role-use-case.js";
import { SyncRegistryUseCaseImpl } from "./domain/registry/use-cases/sync-registry-use-case.js";
import type { SyncRegistryUseCase } from "./domain/registry/use-cases/sync-registry-use-case.js";
import { ResolveSessionCallerUseCaseImpl } from "./domain/sessions/use-cases/resolve-session-caller-use-case.js";
import { StartSignInUseCaseImpl } from "./domain/sign-in/use-cases/start-sign-in-use-case.js";
import { BanUserUseCaseImpl } from "./domain/users/use-cases/ban-user-use-case.js";
import { BootstrapAdminsUseCaseImpl } from "./domain/users/use-cases/bootstrap-admins-use-case.js";
import type { BootstrapAdminsUseCase } from "./domain/users/use-cases/bootstrap-admins-use-case.js";
import { ListUsersUseCaseImpl } from "./domain/users/use-cases/list-users-use-case.js";

const authzDir = fileURLToPath(new URL("../authz", import.meta.url));
const bundledRegistryPath = fileURLToPath(
  new URL("../registry.json", import.meta.url),
);

export interface DependencyOptions {
  registryPath?: string;
}

export interface Dependencies {
  logger: Logger;
  app: OpenAPIHono;
  bootstrapAdmins: BootstrapAdminsUseCase;
  syncRegistry: SyncRegistryUseCase;
  loadApps: () => Promise<void>;
  close: () => Promise<void>;
}

export function createDependencies(
  config: AppConfig,
  { registryPath = bundledRegistryPath }: DependencyOptions = {},
): Dependencies {
  // External
  const logger = pino({ level: config.logLevel });
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    ...PostgresDbSource.poolTimeouts,
  });
  pool.on("error", (err) => {
    logger.warn({ err }, "idle database client failed");
  });

  // Data
  const db = new PostgresDbSource({ pool });
  const principalRolesSource = new PostgresPrincipalRolesSource(db);
  const betterAuthInstance = new PostgresBetterAuthInstanceSource({
    pool,
    baseUrl: config.baseUrl,
    secret: config.betterAuthSecret,
    googleClientId: config.googleClientId,
    googleClientSecret: config.googleClientSecret,
    cookieDomain: config.cookieDomain,
    principalRoles: principalRolesSource,
  });
  const betterAuthSignIn = new PostgresBetterAuthSignInSource(
    betterAuthInstance,
  );
  const betterAuthUsers = new PostgresBetterAuthUsersSource(betterAuthInstance);
  const betterAuthDevices = new PostgresBetterAuthDevicesSource(
    betterAuthInstance,
  );
  const betterAuthRegistry = new PostgresBetterAuthRegistrySource(
    betterAuthInstance,
  );
  const betterAuthHttp = new PostgresBetterAuthHttpSource(betterAuthInstance);
  const betterAuthKeys = new PostgresBetterAuthKeysSource(betterAuthInstance);
  const betterAuthTokenSigner = new PostgresBetterAuthTokenSignerSource(
    betterAuthInstance,
  );
  const jsonFileSource = new FsJsonFileSource();
  const signInRepo = new BetterAuthSignInRepo(betterAuthSignIn);
  const usersRepo = new BetterAuthUsersRepo(betterAuthUsers);
  const sessionsRepo = new BetterAuthSessionsRepo(betterAuthSignIn);
  const devicesRepo = new BetterAuthDevicesRepo(
    betterAuthDevices,
    betterAuthRegistry,
  );
  const authEndpointsRepo = new BetterAuthEndpointsRepo(betterAuthHttp);
  const grantsRepo = new PostgresGrantsRepo(db);
  const principalRolesRepo = new PostgresPrincipalRolesRepo(
    principalRolesSource,
  );
  const registryStoreRepo = new ProviderRegistryStoreRepo(
    betterAuthRegistry,
    db,
  );
  const appsRepo = new SnapshotAppsRepo(registryStoreRepo);
  const declaredRegistryRepo = new FileDeclaredRegistryRepo(
    jsonFileSource,
    registryPath,
  );
  const bearerVerifyRepo = new LocalBearerVerifyRepo({
    source: betterAuthKeys,
    issuer: config.baseUrl,
    authzDir,
  });
  const tokenMinterRepo = new BetterAuthTokenMinterRepo(betterAuthTokenSigner);
  const { authRepo } = createAuthData({
    keys: (header, token) => betterAuthKeys.getVerificationKey(header, token),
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
  const bootstrapAdmins = new BootstrapAdminsUseCaseImpl(usersRepo);
  const listUsers = new ListUsersUseCaseImpl(usersRepo, assertCan);
  const banUser = new BanUserUseCaseImpl(usersRepo, assertCan);
  const listDevices = new ListDevicesUseCaseImpl(devicesRepo, assertCan);
  const revokeDevice = new RevokeDeviceUseCaseImpl(devicesRepo, assertCan);
  const listAuthEndpoints = new ListAuthEndpointsUseCaseImpl(authEndpointsRepo);
  const forwardAuthEndpoint = new ForwardAuthEndpointUseCaseImpl(
    authEndpointsRepo,
  );
  const getDiscoveryMetadata = new GetDiscoveryMetadataUseCaseImpl(
    authEndpointsRepo,
  );
  const listGrants = new ListGrantsUseCaseImpl(grantsRepo, assertCan);
  const grantRole = new GrantRoleUseCaseImpl(
    grantsRepo,
    appsRepo,
    usersRepo,
    assertCan,
  );
  const revokeRole = new RevokeRoleUseCaseImpl(grantsRepo, assertCan);
  const syncRegistry = new SyncRegistryUseCaseImpl(
    declaredRegistryRepo,
    registryStoreRepo,
  );
  const verifyGateRequest = new VerifyGateRequestUseCaseImpl(
    appsRepo,
    bearerVerifyRepo,
    sessionsRepo,
    principalRolesRepo,
    tokenMinterRepo,
    {
      loginUrl: new URL("/login", config.baseUrl).href,
      redirectRule: {
        parentDomain: config.cookieDomain,
        fallback: config.baseUrl,
      },
    },
  );

  // App
  const server: HttpServer = new HonoHttpServer({
    logger,
    authentication: new SessionAuthenticationMiddleware(
      resolveSessionCaller,
      betterAuthInstance.sessionCookieName,
    ),
    publicRoutes: [
      new HealthRoute(() => db.ping()),
      new SignInRoute(startSignIn),
      new LoginRoute(startSignIn),
      new AuthEndpointsRoute(listAuthEndpoints, forwardAuthEndpoint),
      new VerifyRoute(verifyGateRequest),
      new WellKnownRoute(getDiscoveryMetadata),
    ],
    routes: [
      new AdminUsersRoute(listUsers, banUser),
      new AdminGrantsRoute(listGrants, grantRole, revokeRole),
      new DevicesRoute(listDevices, revokeDevice),
    ],
  });

  return {
    logger,
    app: server.app,
    bootstrapAdmins,
    syncRegistry,
    loadApps: () => appsRepo.load(),
    close: () => pool.end(),
  };
}
