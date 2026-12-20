import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import {
  oauthDeviceAuthorization,
  oauthProvider,
} from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { admin, jwt } from "better-auth/plugins";
import type pg from "pg";
import type { PrincipalRolesSource } from "../db/principal-roles-source.js";
import { InsaengPluginSource } from "./insaeng-plugin-source.js";

const secondsPerDay = 60 * 60 * 24;
const accessTokenSeconds = 5 * 60;

const defaultSystemUserId = "insaeng-system";
const registryClientReference = "insaeng-registry";
const requestedClientId = new AsyncLocalStorage<string>();

export interface PostgresBetterAuthInstanceSourceOptions {
  pool: pg.Pool;
  baseUrl: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
  cookieDomain: string;
  principalRoles: PrincipalRolesSource;
  systemUserId?: string;
}

interface AccessTokenClaimsInput {
  user?: { id: string } | null;
  client: { clientId: string };
  resources?: string[];
}

function principalAccessTokenClaims(principalRoles: PrincipalRolesSource) {
  return async ({ user, client, resources }: AccessTokenClaimsInput) => {
    const app = resources?.length === 1 ? resources[0] : undefined;
    if (app === undefined) {
      return {};
    }
    const granted = await principalRoles.rolesFor(
      user
        ? { subjectKind: "user", subjectId: user.id, app }
        : { subjectKind: "client", subjectId: client.clientId, app },
    );
    return { ...granted };
  };
}

function createBetterAuth(config: PostgresBetterAuthInstanceSourceOptions) {
  const systemUserId = config.systemUserId ?? defaultSystemUserId;
  const isSystemUser = ({ user }: { user?: { id: string } }) =>
    user?.id === systemUserId;

  const auth = betterAuth({
    baseURL: config.baseUrl,
    secret: config.secret,
    database: config.pool,
    telemetry: { enabled: false },
    trustedOrigins: [`https://*.${config.cookieDomain}`],
    socialProviders: {
      google: {
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
      },
    },
    session: {
      expiresIn: 7 * secondsPerDay,
      updateAge: secondsPerDay,
    },
    advanced: {
      disableOriginCheck: false,
      useSecureCookies: true,
      crossSubDomainCookies: { enabled: true, domain: config.cookieDomain },
      defaultCookieAttributes: {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
      },
    },
    databaseHooks: {
      user: {
        update: {
          after: async (user): Promise<void> => {
            if (user.banned !== true) {
              return;
            }
            const { adapter } = await auth.$context;
            await adapter.updateMany({
              model: "oauthRefreshToken",
              where: [
                { field: "userId", value: user.id },
                { field: "revoked", value: null },
              ],
              update: { revoked: new Date() },
            });
          },
        },
      },
    },
    plugins: [
      admin(),
      jwt({
        jwks: {
          keyPairConfig: { alg: "EdDSA", crv: "Ed25519" },
          rotationInterval: 90 * secondsPerDay,
          gracePeriod: 30 * secondsPerDay,
        },
        jwt: { issuer: config.baseUrl },
        disableSettingJwtHeader: true,
      }),
      oauthProvider({
        loginPage: "/login",
        consentPage: `/api/auth${InsaengPluginSource.consentRequiredPath}`,
        scopes: ["openid", "profile", "email", "offline_access", "service"],
        grantTypes: [
          "authorization_code",
          "refresh_token",
          "client_credentials",
          "urn:ietf:params:oauth:grant-type:device_code",
        ],
        accessTokenExpiresIn: accessTokenSeconds,
        m2mAccessTokenExpiresIn: accessTokenSeconds,
        enforcePerClientResources: true,
        clientPrivileges: isSystemUser,
        resourcePrivileges: isSystemUser,
        clientReference: () => registryClientReference,
        generateClientId: () => requestedClientId.getStore() ?? randomUUID(),
        extensions: [
          {
            claims: {
              accessToken: principalAccessTokenClaims(config.principalRoles),
            },
          },
        ],
      }),
      oauthDeviceAuthorization(),
      new InsaengPluginSource({ systemUserId, issuer: config.baseUrl }),
    ],
  });
  return auth;
}

export type BetterAuth = ReturnType<typeof createBetterAuth>;

export interface BetterAuthInstanceSource {
  readonly auth: BetterAuth;
}

export class PostgresBetterAuthInstanceSource implements BetterAuthInstanceSource {
  static readonly defaultSystemUserId = defaultSystemUserId;
  static readonly registryClientReference = registryClientReference;
  static readonly requestedClientId = requestedClientId;

  static parseRoles(role: string | null | undefined): string[] {
    return (role ?? "")
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "");
  }

  readonly auth: BetterAuth;

  constructor(options: PostgresBetterAuthInstanceSourceOptions) {
    this.auth = createBetterAuth(options);
  }
}
