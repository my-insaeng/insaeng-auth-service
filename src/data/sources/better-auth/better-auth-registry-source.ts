import { APIError } from "better-auth/api";
import {
  type BetterAuth,
  type BetterAuthInstanceSource,
  PostgresBetterAuthInstanceSource,
} from "./better-auth-instance-source.js";
import type { ClientJwks } from "./insaeng-plugin-source.js";

const { registryClientReference, requestedClientId } =
  PostgresBetterAuthInstanceSource;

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

export interface BetterAuthRegistrySource {
  systemSessionHeaders(): Promise<Headers>;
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

export class PostgresBetterAuthRegistrySource implements BetterAuthRegistrySource {
  private readonly auth: BetterAuth;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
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
