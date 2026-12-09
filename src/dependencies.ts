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
import { AdminRegistryRoute } from "./app/http/admin/admin-registry-route.js";
import { AdminUsersRoute } from "./app/http/admin/admin-users-route.js";
import { HonoHttpServer } from "./app/http/http-server.js";
import { StreamPromoteSignedUpAdminsJob } from "./app/jobs/promote-signed-up-admins-job.js";
import type { PromoteSignedUpAdminsJob } from "./app/jobs/promote-signed-up-admins-job.js";
import { IntervalRegistrySyncJob } from "./app/jobs/registry-sync-job.js";
import type { RegistrySyncJob } from "./app/jobs/registry-sync-job.js";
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
import { KubernetesDeclaredRegistryRepo } from "./data/registry/declared-registry-repo.js";
import { InMemoryRegistryStatusRepo } from "./data/registry/registry-status-repo.js";
import { ProviderRegistryStoreRepo } from "./data/registry/registry-store-repo.js";
import { BetterAuthSessionsRepo } from "./data/sessions/sessions-repo.js";
import { BetterAuthSignInRepo } from "./data/sign-in/sign-in-repo.js";
import { BetterAuthTokenMinterRepo } from "./data/tokens/token-minter-repo.js";
import { BetterAuthUsersRepo } from "./data/users/users-repo.js";
import { PostgresBetterAuthSource } from "./data/sources/better-auth/better-auth-source.js";
import { PostgresDbSource } from "./data/sources/db/db-source.js";
import { PostgresPrincipalRolesSource } from "./data/sources/db/principal-roles-source.js";
import { ClientNodeKubernetesSource } from "./data/sources/kubernetes/kubernetes-source.js";
import { ForwardAuthEndpointUseCaseImpl } from "./domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import { GetDiscoveryMetadataUseCaseImpl } from "./domain/auth-endpoints/use-cases/get-discovery-metadata-use-case.js";
import { DecideAuthzUseCaseImpl } from "./domain/authz-decisions/use-cases/decide-authz-use-case.js";
import { VerifyRequestUseCaseImpl } from "./domain/authz-decisions/use-cases/verify-request-use-case.js";
import { ListDevicesUseCaseImpl } from "./domain/devices/use-cases/list-devices-use-case.js";
import { RevokeDeviceUseCaseImpl } from "./domain/devices/use-cases/revoke-device-use-case.js";
import { ListInertGrantsUseCaseImpl } from "./domain/grants/use-cases/list-inert-grants-use-case.js";
import { GrantRoleUseCaseImpl } from "./domain/grants/use-cases/grant-role-use-case.js";
import { ListGrantsUseCaseImpl } from "./domain/grants/use-cases/list-grants-use-case.js";
import { RevokeRoleUseCaseImpl } from "./domain/grants/use-cases/revoke-role-use-case.js";
import { ReadRegistryStatusUseCaseImpl } from "./domain/registry/use-cases/read-registry-status-use-case.js";
import { RunRegistrySyncUseCaseImpl } from "./domain/registry/use-cases/run-registry-sync-use-case.js";
import { SyncRegistryUseCaseImpl } from "./domain/registry/use-cases/sync-registry-use-case.js";
import { ResolveSessionCallerUseCaseImpl } from "./domain/sessions/use-cases/resolve-session-caller-use-case.js";
import { StartSignInUseCaseImpl } from "./domain/sign-in/use-cases/start-sign-in-use-case.js";
import { BuildClaimsUseCaseImpl } from "./domain/tokens/use-cases/build-claims-use-case.js";
import { BanUserUseCaseImpl } from "./domain/users/use-cases/ban-user-use-case.js";
import { BootstrapAdminsUseCaseImpl } from "./domain/users/use-cases/bootstrap-admins-use-case.js";
import type { BootstrapAdminsUseCase } from "./domain/users/use-cases/bootstrap-admins-use-case.js";
import { ListUsersUseCaseImpl } from "./domain/users/use-cases/list-users-use-case.js";
import { PromoteSignedUpAdminsUseCaseImpl } from "./domain/users/use-cases/promote-signed-up-admins-use-case.js";

const authzDir = fileURLToPath(new URL("../authz", import.meta.url));

export interface Dependencies {
  logger: Logger;
  app: OpenAPIHono;
  bootstrapAdmins: BootstrapAdminsUseCase;
  promoteSignedUpAdminsJob: PromoteSignedUpAdminsJob;
  registrySyncJob: RegistrySyncJob;
  close: () => Promise<void>;
}

export function createDependencies(config: AppConfig): Dependencies {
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
  const betterAuth = new PostgresBetterAuthSource({
    pool,
    baseUrl: config.baseUrl,
    secret: config.betterAuthSecret,
    googleClientId: config.googleClientId,
    googleClientSecret: config.googleClientSecret,
    cookieDomain: config.cookieDomain,
    principalRoles: principalRolesSource,
  });
  const signInRepo = new BetterAuthSignInRepo(betterAuth);
  const usersRepo = new BetterAuthUsersRepo(betterAuth);
  const sessionsRepo = new BetterAuthSessionsRepo(betterAuth);
  const devicesRepo = new BetterAuthDevicesRepo(betterAuth);
  const authEndpointsRepo = new BetterAuthEndpointsRepo(betterAuth);
  const grantsRepo = new PostgresGrantsRepo(db);
  const principalRolesRepo = new PostgresPrincipalRolesRepo(
    principalRolesSource,
  );
  const registryStoreRepo = new ProviderRegistryStoreRepo(betterAuth, db);
  const registryStatusRepo = new InMemoryRegistryStatusRepo();
  const declaredRegistryRepo = new KubernetesDeclaredRegistryRepo(
    new ClientNodeKubernetesSource(),
  );
  const bearerVerifyRepo = new LocalBearerVerifyRepo({
    source: betterAuth,
    issuer: config.baseUrl,
    authzDir,
  });
  const tokenMinterRepo = new BetterAuthTokenMinterRepo(betterAuth);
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
  const bootstrapAdmins = new BootstrapAdminsUseCaseImpl(usersRepo);
  const promoteSignedUpAdmins = new PromoteSignedUpAdminsUseCaseImpl(
    usersRepo,
    bootstrapAdmins,
  );
  const listUsers = new ListUsersUseCaseImpl(usersRepo, assertCan);
  const banUser = new BanUserUseCaseImpl(usersRepo, assertCan);
  const listDevices = new ListDevicesUseCaseImpl(devicesRepo, assertCan);
  const revokeDevice = new RevokeDeviceUseCaseImpl(devicesRepo, assertCan);
  const forwardAuthEndpoint = new ForwardAuthEndpointUseCaseImpl(
    authEndpointsRepo,
  );
  const getDiscoveryMetadata = new GetDiscoveryMetadataUseCaseImpl(
    authEndpointsRepo,
  );
  const listGrants = new ListGrantsUseCaseImpl(grantsRepo, assertCan);
  const grantRole = new GrantRoleUseCaseImpl(
    grantsRepo,
    registryStoreRepo,
    usersRepo,
    assertCan,
  );
  const revokeRole = new RevokeRoleUseCaseImpl(grantsRepo, assertCan);
  const decideAuthz = new DecideAuthzUseCaseImpl(
    registryStoreRepo,
    bearerVerifyRepo,
    sessionsRepo,
    principalRolesRepo,
  );
  const buildClaims = new BuildClaimsUseCaseImpl(principalRolesRepo);
  const listInertGrants = new ListInertGrantsUseCaseImpl(
    grantsRepo,
    registryStoreRepo,
  );
  const readRegistryStatus = new ReadRegistryStatusUseCaseImpl(
    registryStoreRepo,
    registryStatusRepo,
    listInertGrants,
    assertCan,
  );
  const runRegistrySync = new RunRegistrySyncUseCaseImpl(
    new SyncRegistryUseCaseImpl(
      declaredRegistryRepo,
      registryStoreRepo,
      listInertGrants,
    ),
    declaredRegistryRepo,
    registryStatusRepo,
  );
  const verifyRequest = new VerifyRequestUseCaseImpl(
    decideAuthz,
    buildClaims,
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
    authentication: new SessionAuthenticationMiddleware(resolveSessionCaller),
    publicRoutes: [
      new HealthRoute(() => db.ping()),
      new SignInRoute(startSignIn),
      new LoginRoute(startSignIn),
      new AuthEndpointsRoute(forwardAuthEndpoint),
      new VerifyRoute(verifyRequest),
      new WellKnownRoute(getDiscoveryMetadata),
    ],
    routes: [
      new AdminUsersRoute(listUsers, banUser),
      new AdminRegistryRoute(readRegistryStatus),
      new AdminGrantsRoute(listGrants, grantRole, revokeRole),
      new DevicesRoute(listDevices, revokeDevice),
    ],
  });

  const promoteSignedUpAdminsJob = new StreamPromoteSignedUpAdminsJob(
    promoteSignedUpAdmins,
    { adminEmails: config.bootstrapAdminEmails, logger },
  );
  const registrySyncJob = new IntervalRegistrySyncJob(runRegistrySync, {
    intervalSeconds: config.registrySyncIntervalSeconds,
    logger,
  });

  return {
    logger,
    app: server.app,
    bootstrapAdmins,
    promoteSignedUpAdminsJob,
    registrySyncJob,
    close: () => pool.end(),
  };
}
