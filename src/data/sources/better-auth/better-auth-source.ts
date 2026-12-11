import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { EventEmitter, on } from "node:events";
import {
  oauthDeviceAuthorization,
  oauthProvider,
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { validatePublicClientJwks } from "@better-auth/oauth-provider/internal";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { admin, jwt, type UserWithRole } from "better-auth/plugins";
import {
  createLocalJWKSet,
  errors,
  type CryptoKey,
  type FlattenedJWSInput,
  type JWSHeaderParameters,
} from "jose";
import type pg from "pg";
import type { PrincipalRolesSource } from "../db/principal-roles-source.js";
import {
  type ClientJwks,
  InsaengPluginSource,
  type SignedAccessTokenClaims,
} from "./insaeng-plugin-source.js";

const secondsPerDay = 60 * 60 * 24;
const userPageSize = 100;
const accessTokenSeconds = 5 * 60;
const systemSessionRenewalMs = secondsPerDay * 1000;
const verificationKeysMaxAgeMs = 5 * 60 * 1000;

const defaultSystemUserId = "insaeng-system";
const registryClientReference = "insaeng-registry";
const requestedClientId = new AsyncLocalStorage<string>();
const userCreatedEvent = "userCreated";

export interface BetterAuthSourceOptions {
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

function createBetterAuth(
  config: BetterAuthSourceOptions,
  userEvents: EventEmitter,
) {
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
        create: {
          after: (user): Promise<void> => {
            userEvents.emit(userCreatedEvent, user);
            return Promise.resolve();
          },
        },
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
export type BetterAuthSession = NonNullable<
  Awaited<ReturnType<BetterAuth["api"]["getSession"]>>
>;
export type BetterAuthJwks = Awaited<ReturnType<BetterAuth["api"]["getJwks"]>>;
export type BetterAuthUser = UserWithRole;
export type BetterAuthUserChanges = Partial<
  Pick<BetterAuthUser, "role" | "banned" | "banReason" | "banExpires">
>;

export interface BetterAuthSocialSignIn {
  provider: "google";
  callbackURL: string;
  errorCallbackURL: string;
  oauth_query?: string | undefined;
}
export interface BetterAuthSessionWithCookies {
  session: BetterAuthSession | null;
  setCookies: string[];
}
export interface BetterAuthRedirect {
  url: string;
  setCookies: string[];
}
export interface BetterAuthRefreshToken {
  id: string;
  userId: string;
  clientId: string;
  createdAt: Date;
  expiresAt: Date;
  revoked?: Date | null;
  rotatedAt?: Date | null;
}
export interface BetterAuthOAuthClient {
  clientId: string;
  name?: string | null;
  tokenEndpointAuthMethod?: string | null;
}
export interface BetterAuthRegistryOAuthClient extends BetterAuthOAuthClient {
  redirectUris?: unknown;
  grantTypes?: unknown;
  jwks?: string | null;
  disabled?: boolean | null;
  metadata?: unknown;
}
export type BetterAuthOAuthClientRegistration = NonNullable<
  Parameters<BetterAuth["api"]["adminCreateOAuthClient"]>[0]
>["body"];
export type BetterAuthOAuthClientUpdate = NonNullable<
  Parameters<BetterAuth["api"]["adminUpdateOAuthClient"]>[0]
>["body"]["update"];

export interface BetterAuthOAuthResource {
  identifier: string;
  name: string;
  accessTokenTtl?: number | null;
  disabled?: boolean | null;
  metadata?: unknown;
}
export interface BetterAuthOAuthResourceChanges {
  name?: string;
  accessTokenTtl?: number | null;
  disabled?: boolean;
  metadata?: Record<string, unknown> | null;
}

export interface BetterAuthSource {
  handler(request: Request): Promise<Response>;
  authServerMetadata(request: Request): Promise<Response>;
  openIdConfiguration(request: Request): Promise<Response>;
  signInSocial(
    signIn: BetterAuthSocialSignIn,
  ): Promise<BetterAuthRedirect | null>;
  getSession(headers: Headers): Promise<BetterAuthSession | null>;
  getSessionWithCookies(
    headers: Headers,
  ): Promise<BetterAuthSessionWithCookies>;
  getJwks(): Promise<BetterAuthJwks>;
  getVerificationKey(
    header: JWSHeaderParameters,
    token: FlattenedJWSInput,
  ): Promise<CryptoKey>;
  findUserByEmail(email: string): Promise<BetterAuthUser | null>;
  findUserById(id: string): Promise<BetterAuthUser | null>;
  listUsers(): Promise<BetterAuthUser[]>;
  updateUser(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<BetterAuthUser | null>;
  deleteUserSessions(userId: string): Promise<void>;
  systemSessionHeaders(): Promise<Headers>;
  createdUsers(signal: AbortSignal): AsyncIterable<BetterAuthUser>;
  listUnrevokedRefreshTokens(userId: string): Promise<BetterAuthRefreshToken[]>;
  findRefreshToken(id: string): Promise<BetterAuthRefreshToken | null>;
  revokeRefreshToken(id: string): Promise<void>;
  findOAuthClients(clientIds: string[]): Promise<BetterAuthOAuthClient[]>;
  replaceClientJwks(clientId: string, jwks: ClientJwks): Promise<void>;
  clientJwksRefusal(jwks: ClientJwks): string | null;
  signAccessToken(
    claims: SignedAccessTokenClaims,
    lifetimeSeconds: number,
  ): Promise<string>;
  listOAuthResources(): Promise<BetterAuthOAuthResource[]>;
  findOAuthResource(
    identifier: string,
  ): Promise<BetterAuthOAuthResource | null>;
  createOAuthResource(
    identifier: string,
    resource: BetterAuthOAuthResourceChanges,
  ): Promise<void>;
  updateOAuthResource(
    identifier: string,
    changes: BetterAuthOAuthResourceChanges,
  ): Promise<void>;
  listRegistryOAuthClients(): Promise<BetterAuthRegistryOAuthClient[]>;
  createOAuthClient(
    clientId: string,
    registration: BetterAuthOAuthClientRegistration,
  ): Promise<void>;
  updateOAuthClient(
    clientId: string,
    update: BetterAuthOAuthClientUpdate,
  ): Promise<void>;
  listClientResources(clientId: string): Promise<string[]>;
  linkClientResource(clientId: string, identifier: string): Promise<void>;
  unlinkClientResource(clientId: string, identifier: string): Promise<void>;
}

function isInvalidSignedQuery(error: unknown): boolean {
  return (
    error instanceof APIError &&
    error.status === "BAD_REQUEST" &&
    error.body?.error === "invalid_signature"
  );
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof APIError && error.status === "UNAUTHORIZED";
}

type SystemSession = Awaited<
  ReturnType<BetterAuth["api"]["insaengSystemSession"]>
>;

export class PostgresBetterAuthSource implements BetterAuthSource {
  static readonly defaultSystemUserId = defaultSystemUserId;
  static readonly requestedClientId = requestedClientId;

  readonly auth: BetterAuth;
  private readonly userEvents = new EventEmitter();
  private systemSession: Promise<SystemSession> | undefined;
  private verificationKeys = createLocalJWKSet({ keys: [] });
  private verificationKeysFetchedAt = Number.NEGATIVE_INFINITY;

  constructor(options: BetterAuthSourceOptions) {
    this.auth = createBetterAuth(options, this.userEvents);
  }

  handler(request: Request): Promise<Response> {
    return this.auth.handler(request);
  }

  authServerMetadata(request: Request): Promise<Response> {
    return oauthProviderAuthServerMetadata(this.auth)(request);
  }

  openIdConfiguration(request: Request): Promise<Response> {
    return oauthProviderOpenIdConfigMetadata(this.auth)(request);
  }

  async signInSocial(
    signIn: BetterAuthSocialSignIn,
  ): Promise<BetterAuthRedirect | null> {
    try {
      const { headers, response } = await this.auth.api.signInSocial({
        body: signIn,
        returnHeaders: true,
      });
      if (response.url === undefined) {
        throw new Error(
          `better-auth gave no sign-in URL for ${signIn.provider}`,
        );
      }
      return { url: response.url, setCookies: headers.getSetCookie() };
    } catch (error) {
      if (isInvalidSignedQuery(error)) {
        return null;
      }
      throw error;
    }
  }

  getSession(headers: Headers): Promise<BetterAuthSession | null> {
    return this.auth.api.getSession({ headers });
  }

  async getSessionWithCookies(
    headers: Headers,
  ): Promise<BetterAuthSessionWithCookies> {
    const { headers: responseHeaders, response } =
      await this.auth.api.getSession({ headers, returnHeaders: true });
    return { session: response, setCookies: responseHeaders.getSetCookie() };
  }

  getJwks(): Promise<BetterAuthJwks> {
    return this.auth.api.getJwks();
  }

  async getVerificationKey(
    header: JWSHeaderParameters,
    token: FlattenedJWSInput,
  ): Promise<CryptoKey> {
    if (
      Date.now() - this.verificationKeysFetchedAt >=
      verificationKeysMaxAgeMs
    ) {
      await this.refetchVerificationKeys();
    }
    try {
      return await this.verificationKeys(header, token);
    } catch (error) {
      if (!(error instanceof errors.JWKSNoMatchingKey)) {
        throw error;
      }
      await this.refetchVerificationKeys();
      return this.verificationKeys(header, token);
    }
  }

  private async refetchVerificationKeys(): Promise<void> {
    this.verificationKeys = createLocalJWKSet(await this.getJwks());
    this.verificationKeysFetchedAt = Date.now();
  }

  async findUserByEmail(email: string): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    const found = await internalAdapter.findUserByEmail(email);
    return found === null ? null : (found.user as BetterAuthUser);
  }

  async findUserById(id: string): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    return (await internalAdapter.findUserById(id)) as BetterAuthUser | null;
  }

  async listUsers(): Promise<BetterAuthUser[]> {
    const { internalAdapter } = await this.auth.$context;
    const users: BetterAuthUser[] = [];
    for (;;) {
      const page = (await internalAdapter.listUsers(
        userPageSize,
        users.length,
        { field: "id", direction: "asc" },
      )) as BetterAuthUser[];
      users.push(...page);
      if (page.length < userPageSize) {
        return users;
      }
    }
  }

  async updateUser(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    return (await internalAdapter.updateUser(
      id,
      changes,
    )) as BetterAuthUser | null;
  }

  async deleteUserSessions(userId: string): Promise<void> {
    const { internalAdapter } = await this.auth.$context;
    await internalAdapter.deleteUserSessions(userId);
  }

  async systemSessionHeaders(): Promise<Headers> {
    let session = await this.systemSession?.catch(() => undefined);
    if (
      session === undefined ||
      session.expiresAt.getTime() - Date.now() < systemSessionRenewalMs
    ) {
      this.systemSession = this.auth.api.insaengSystemSession();
      session = await this.systemSession;
    }
    return new Headers({ cookie: session.cookie });
  }

  private async asSystem<T>(
    call: (headers: Headers) => Promise<T>,
  ): Promise<T> {
    const headers = await this.systemSessionHeaders();
    const usedSession = this.systemSession;
    try {
      return await call(headers);
    } catch (error) {
      if (!isUnauthorized(error)) {
        throw error;
      }
      if (this.systemSession === usedSession) {
        this.systemSession = undefined;
      }
      return call(await this.systemSessionHeaders());
    }
  }

  async listUnrevokedRefreshTokens(
    userId: string,
  ): Promise<BetterAuthRefreshToken[]> {
    const { adapter } = await this.auth.$context;
    return adapter.findMany<BetterAuthRefreshToken>({
      model: "oauthRefreshToken",
      where: [
        { field: "userId", value: userId },
        { field: "revoked", value: null },
      ],
      sortBy: { field: "createdAt", direction: "asc" },
    });
  }

  async findRefreshToken(id: string): Promise<BetterAuthRefreshToken | null> {
    const { adapter } = await this.auth.$context;
    return adapter.findOne<BetterAuthRefreshToken>({
      model: "oauthRefreshToken",
      where: [{ field: "id", value: id }],
    });
  }

  async revokeRefreshToken(id: string): Promise<void> {
    const { adapter } = await this.auth.$context;
    await adapter.updateMany({
      model: "oauthRefreshToken",
      where: [
        { field: "id", value: id },
        { field: "revoked", value: null },
      ],
      update: { revoked: new Date() },
    });
    await adapter.deleteMany({
      model: "oauthAccessToken",
      where: [{ field: "refreshId", value: id }],
    });
  }

  async findOAuthClients(
    clientIds: string[],
  ): Promise<BetterAuthOAuthClient[]> {
    if (clientIds.length === 0) {
      return [];
    }
    const { adapter } = await this.auth.$context;
    return adapter.findMany<BetterAuthOAuthClient>({
      model: "oauthClient",
      where: [{ field: "clientId", operator: "in", value: clientIds }],
    });
  }

  async replaceClientJwks(clientId: string, jwks: ClientJwks): Promise<void> {
    await this.auth.api.insaengReplaceClientJwks({ body: { clientId, jwks } });
  }

  clientJwksRefusal(jwks: ClientJwks): string | null {
    const checked = validatePublicClientJwks(jwks);
    return checked.valid ? null : checked.error;
  }

  async signAccessToken(
    claims: SignedAccessTokenClaims,
    lifetimeSeconds: number,
  ): Promise<string> {
    const { token } = await this.auth.api.insaengSignAccessToken({
      body: { claims, lifetimeSeconds },
    });
    return token;
  }

  async listOAuthResources(): Promise<BetterAuthOAuthResource[]> {
    const resources: unknown = await this.asSystem((headers) =>
      this.auth.api.adminListOAuthResources({ headers }),
    );
    return resources as BetterAuthOAuthResource[];
  }

  async findOAuthResource(
    identifier: string,
  ): Promise<BetterAuthOAuthResource | null> {
    try {
      const resource: unknown = await this.asSystem((headers) =>
        this.auth.api.adminGetOAuthResource({
          headers,
          params: { identifier },
        }),
      );
      return resource as BetterAuthOAuthResource;
    } catch (error) {
      if (error instanceof APIError && error.status === "NOT_FOUND") {
        return null;
      }
      throw error;
    }
  }

  async createOAuthResource(
    identifier: string,
    resource: BetterAuthOAuthResourceChanges,
  ): Promise<void> {
    await this.asSystem((headers) =>
      this.auth.api.adminCreateOAuthResource({
        headers,
        body: { ...resource, identifier },
      }),
    );
  }

  async updateOAuthResource(
    identifier: string,
    changes: BetterAuthOAuthResourceChanges,
  ): Promise<void> {
    await this.asSystem((headers) =>
      this.auth.api.adminUpdateOAuthResource({
        headers,
        params: { identifier },
        body: changes,
      }),
    );
  }

  createdUsers(signal: AbortSignal): AsyncIterable<BetterAuthUser> {
    const events = on(this.userEvents, userCreatedEvent, { signal });
    return (async function* () {
      try {
        for await (const [user] of events as AsyncIterable<[BetterAuthUser]>) {
          yield user;
        }
      } catch (error) {
        if (!signal.aborted) {
          throw error;
        }
      }
    })();
  }

  async listRegistryOAuthClients(): Promise<BetterAuthRegistryOAuthClient[]> {
    const { adapter } = await this.auth.$context;
    return adapter.findMany<BetterAuthRegistryOAuthClient>({
      model: "oauthClient",
      where: [{ field: "referenceId", value: registryClientReference }],
    });
  }

  async createOAuthClient(
    clientId: string,
    registration: BetterAuthOAuthClientRegistration,
  ): Promise<void> {
    await this.asSystem((headers) =>
      requestedClientId.run(clientId, () =>
        this.auth.api.adminCreateOAuthClient({ headers, body: registration }),
      ),
    );
  }

  async updateOAuthClient(
    clientId: string,
    update: BetterAuthOAuthClientUpdate,
  ): Promise<void> {
    await this.asSystem((headers) =>
      this.auth.api.adminUpdateOAuthClient({
        headers,
        body: { client_id: clientId, update },
      }),
    );
  }

  async listClientResources(clientId: string): Promise<string[]> {
    const { adapter } = await this.auth.$context;
    const links = await adapter.findMany<{ resourceId: string }>({
      model: "oauthClientResource",
      where: [{ field: "clientId", value: clientId }],
    });
    return links.map((link) => link.resourceId);
  }

  async linkClientResource(
    clientId: string,
    identifier: string,
  ): Promise<void> {
    await this.asSystem((headers) =>
      this.auth.api.adminLinkClientResource({
        headers,
        params: { identifier, client_id: clientId },
      }),
    );
  }

  async unlinkClientResource(
    clientId: string,
    identifier: string,
  ): Promise<void> {
    await this.asSystem((headers) =>
      this.auth.api.adminUnlinkClientResource({
        headers,
        params: { identifier, client_id: clientId },
      }),
    );
  }
}
