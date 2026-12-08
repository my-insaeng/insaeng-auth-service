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
