export type AuthEndpointMethod = "GET" | "POST";

export interface AuthEndpoint {
  readonly method: AuthEndpointMethod;
  readonly path: string;
}

export type DiscoveryDocument =
  "oauth-authorization-server" | "openid-configuration";

export type DiscoveryMetadata = Readonly<Record<string, unknown>>;
