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
  { method: "POST", path: "/api/auth/device/code" },
  { method: "GET", path: "/api/auth/device" },
  { method: "POST", path: "/api/auth/device/approve" },
  { method: "POST", path: "/api/auth/device/deny" },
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

const ADVERTISED_LOCATION_KEY = /^(?:\w+_endpoint|jwks_uri)$/;
const ENDPOINT_AUTH_KEY = /^(\w+_endpoint)_auth_/;
const ENDPOINT_AUTH_METHODS_KEY_SUFFIX = "_endpoint_auth_methods_supported";
const UNOFFERED_FEATURE_KEYS: ReadonlySet<string> = new Set([
  "backchannel_logout_supported",
  "backchannel_logout_session_supported",
  "dpop_signing_alg_values_supported",
]);
const SUPPORTED_PROMPTS: readonly unknown[] = ["login", "none"];
const CONSENT_REFUSED_PROMPTS: readonly unknown[] = ["consent"];
const SUPPORTED_CLIENT_AUTH_METHODS = ["none", "private_key_jwt"];

function isServedLocation(location: unknown): boolean {
  if (typeof location !== "string" || !URL.canParse(location)) {
    return false;
  }
  const { pathname } = new URL(location);
  return authEndpoints.some((endpoint) => endpoint.path === pathname);
}

function isOffered(key: string, metadata: DiscoveryMetadata): boolean {
  if (UNOFFERED_FEATURE_KEYS.has(key)) {
    return false;
  }
  if (ADVERTISED_LOCATION_KEY.test(key)) {
    return isServedLocation(metadata[key]);
  }
  const authenticatedEndpoint = ENDPOINT_AUTH_KEY.exec(key)?.[1];
  return (
    authenticatedEndpoint === undefined ||
    isServedLocation(metadata[authenticatedEndpoint])
  );
}

function offeredValue(key: string, value: unknown): unknown {
  if (key === "prompt_values_supported" && Array.isArray(value)) {
    return value.filter((prompt) => SUPPORTED_PROMPTS.includes(prompt));
  }
  if (key.endsWith(ENDPOINT_AUTH_METHODS_KEY_SUFFIX)) {
    return SUPPORTED_CLIENT_AUTH_METHODS;
  }
  return value;
}

export function unsupportedPrompts(prompt: string): string[] {
  return prompt
    .split(" ")
    .filter(
      (value) =>
        value !== "" &&
        !SUPPORTED_PROMPTS.includes(value) &&
        !CONSENT_REFUSED_PROMPTS.includes(value),
    );
}

export function servedDiscoveryMetadata(
  metadata: DiscoveryMetadata,
): DiscoveryMetadata {
  return Object.fromEntries(
    Object.entries(metadata)
      .filter(([key]) => isOffered(key, metadata))
      .map(([key, value]) => [key, offeredValue(key, value)]),
  );
}
