export type AuthEndpointMethod = "GET" | "POST";

export interface AuthEndpoint {
  readonly method: AuthEndpointMethod;
  readonly path: string;
}

export const authEndpoints: readonly AuthEndpoint[] = [
  { method: "POST", path: "/api/auth/oauth2/token" },
  { method: "POST", path: "/api/auth/oauth2/revoke" },
  { method: "GET", path: "/api/auth/oauth2/userinfo" },
  { method: "POST", path: "/api/auth/oauth2/userinfo" },
  { method: "GET", path: "/api/auth/oauth2/authorize" },
  { method: "GET", path: "/api/auth/callback/google" },
  { method: "POST", path: "/api/auth/sign-out" },
  { method: "GET", path: "/api/auth/get-session" },
  { method: "GET", path: "/api/auth/jwks" },
  { method: "GET", path: "/api/auth/token" },
  { method: "GET", path: "/api/auth/insaeng/consent-required" },
];

export function findAuthEndpoint(
  method: string,
  path: string,
): AuthEndpoint | undefined {
  return authEndpoints.find(
    (endpoint) => endpoint.method === method && endpoint.path === path,
  );
}

export class NotFound extends Error {
  override readonly name = "NotFound";

  constructor(
    readonly method: string,
    readonly path: string,
  ) {
    super(`No auth endpoint for ${method} ${path}`);
  }
}

export type DiscoveryDocument =
  "oauth-authorization-server" | "openid-configuration";

export type DiscoveryMetadata = Readonly<Record<string, unknown>>;
