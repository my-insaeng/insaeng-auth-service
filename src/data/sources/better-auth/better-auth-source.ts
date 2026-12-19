import { APIError } from "better-auth/api";
import type { UserWithRole } from "better-auth/plugins";
import {
  type BetterAuth,
  type BetterAuthInstanceSource,
  PostgresBetterAuthInstanceSource,
} from "./better-auth-instance-source.js";
import type { ClientJwks } from "./insaeng-plugin-source.js";

const userPageSize = 100;
const { registryClientReference, requestedClientId } =
  PostgresBetterAuthInstanceSource;

export type BetterAuthSession = NonNullable<
  Awaited<ReturnType<BetterAuth["api"]["getSession"]>>
>;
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
  signInSocial(
    signIn: BetterAuthSocialSignIn,
  ): Promise<BetterAuthRedirect | null>;
  getSession(headers: Headers): Promise<BetterAuthSession | null>;
  getSessionWithCookies(
    headers: Headers,
  ): Promise<BetterAuthSessionWithCookies>;
  findUserByEmail(email: string): Promise<BetterAuthUser | null>;
  findUserById(id: string): Promise<BetterAuthUser | null>;
  listUsers(): Promise<BetterAuthUser[]>;
  updateUser(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<BetterAuthUser | null>;
  deleteUserSessions(userId: string): Promise<void>;
  systemSessionHeaders(): Promise<Headers>;
  listUnrevokedRefreshTokens(userId: string): Promise<BetterAuthRefreshToken[]>;
  findRefreshToken(id: string): Promise<BetterAuthRefreshToken | null>;
  revokeRefreshToken(id: string): Promise<void>;
  findOAuthClients(clientIds: string[]): Promise<BetterAuthOAuthClient[]>;
  replaceClientJwks(clientId: string, jwks: ClientJwks): Promise<void>;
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

async function withRefusalDescribed<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const description: unknown =
      error instanceof APIError ? error.body?.error_description : undefined;
    if (typeof description === "string") {
      throw new Error(description, { cause: error });
    }
    throw error;
  }
}

export class PostgresBetterAuthSource implements BetterAuthSource {
  private readonly auth: BetterAuth;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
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
    const { cookie } = await this.auth.api.insaengSystemSession();
    return new Headers({ cookie });
  }

  private async asSystem<T>(
    call: (headers: Headers) => Promise<T>,
  ): Promise<T> {
    return call(await this.systemSessionHeaders());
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
    await this.auth.api.insaengEndRefreshChain({ body: { id } });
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
    await withRefusalDescribed(() =>
      this.auth.api.insaengReplaceClientJwks({ body: { clientId, jwks } }),
    );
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
    await withRefusalDescribed(() =>
      this.asSystem((headers) =>
        requestedClientId.run(clientId, () =>
          this.auth.api.adminCreateOAuthClient({ headers, body: registration }),
        ),
      ),
    );
  }

  async updateOAuthClient(
    clientId: string,
    update: BetterAuthOAuthClientUpdate,
  ): Promise<void> {
    await withRefusalDescribed(() =>
      this.asSystem((headers) =>
        this.auth.api.adminUpdateOAuthClient({
          headers,
          body: { client_id: clientId, update },
        }),
      ),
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
