import { z } from "zod";
import type {
  AuthEndpoint,
  DiscoveryDocument,
  DiscoveryMetadata,
} from "../../domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../domain/auth-endpoints/auth-endpoints-repo.js";
import type { BetterAuthHttpSource } from "../sources/better-auth/better-auth-http-source.js";
import { InsaengPluginSource } from "../sources/better-auth/insaeng-plugin-source.js";

const servedEndpoints: readonly AuthEndpoint[] = [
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

const discoveryMetadataBody = z.record(z.string(), z.unknown());
const providerErrorBody = z.object({ error_description: z.string() });
const unknownTokenDescriptions: ReadonlySet<string> = new Set([
  "token not found",
  "refresh token not found",
  "refresh token revoked",
  "Invalid access token",
]);

const ADVERTISED_LOCATION_KEY = /^(?:\w+_endpoint|jwks_uri)$/;
const ENDPOINT_AUTH_KEY = /^(\w+_endpoint)_auth_/;
const ENDPOINT_AUTH_METHODS_KEY_SUFFIX = "_endpoint_auth_methods_supported";
const UNOFFERED_FEATURE_KEYS: ReadonlySet<string> = new Set([
  "backchannel_logout_supported",
  "backchannel_logout_session_supported",
  "dpop_signing_alg_values_supported",
]);
const DEVICE_CODE_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code";
const SUPPORTED_CLIENT_AUTH_METHODS = ["none", "private_key_jwt"];

function isServedLocation(location: unknown): boolean {
  if (typeof location !== "string" || !URL.canParse(location)) {
    return false;
  }
  const { pathname } = new URL(location);
  return servedEndpoints.some((endpoint) => endpoint.path === pathname);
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

function offeredValue(key: string, metadata: DiscoveryMetadata): unknown {
  const value = metadata[key];
  if (key === "grant_types_supported" && Array.isArray(value)) {
    return value.filter(
      (grantType) =>
        grantType !== DEVICE_CODE_GRANT_TYPE ||
        isServedLocation(metadata.device_authorization_endpoint),
    );
  }
  if (key === "prompt_values_supported" && Array.isArray(value)) {
    return value.filter((prompt) =>
      InsaengPluginSource.supportedPrompts.includes(prompt),
    );
  }
  if (key.endsWith(ENDPOINT_AUTH_METHODS_KEY_SUFFIX)) {
    return SUPPORTED_CLIENT_AUTH_METHODS;
  }
  return value;
}

function servedDiscoveryMetadata(
  metadata: DiscoveryMetadata,
): DiscoveryMetadata {
  return Object.fromEntries(
    Object.keys(metadata)
      .filter((key) => isOffered(key, metadata))
      .map((key) => [key, offeredValue(key, metadata)]),
  );
}

async function rejectsUnknownToken(response: Response): Promise<boolean> {
  if (response.status !== 400) {
    return false;
  }
  const body = providerErrorBody.safeParse(
    await response
      .clone()
      .json()
      .catch(() => undefined),
  );
  return (
    body.success && unknownTokenDescriptions.has(body.data.error_description)
  );
}

async function answerUnknownTokenRevocation(
  response: Response,
): Promise<Response> {
  return (await rejectsUnknownToken(response))
    ? new Response(null, {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    : response;
}

const sessionBody = z.looseObject({
  session: z.looseObject({ token: z.string() }),
});

async function leaveOutSessionToken(response: Response): Promise<Response> {
  if (!response.ok) {
    return response;
  }
  const parsed = sessionBody.safeParse(await response.clone().json());
  if (!parsed.success) {
    return response;
  }
  const session: Record<string, unknown> = { ...parsed.data.session };
  delete session.token;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify({ ...parsed.data, session }), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function normalizedResponse(
  request: Request,
  response: Response,
): Promise<Response> | Response {
  const { pathname } = new URL(request.url);
  switch (`${request.method} ${pathname}`) {
    case "POST /api/auth/oauth2/revoke":
      return answerUnknownTokenRevocation(response);
    case "GET /api/auth/get-session":
      return leaveOutSessionToken(response);
    default:
      return response;
  }
}

export class BetterAuthEndpointsRepo implements AuthEndpointsRepo {
  constructor(private readonly source: BetterAuthHttpSource) {}

  endpoints(): readonly AuthEndpoint[] {
    return servedEndpoints;
  }

  async forward(request: Request): Promise<Response> {
    return normalizedResponse(request, await this.source.handler(request));
  }

  async discoveryMetadata(
    document: DiscoveryDocument,
    request: Request,
  ): Promise<DiscoveryMetadata> {
    const response =
      document === "openid-configuration"
        ? await this.source.openIdConfiguration(request)
        : await this.source.authServerMetadata(request);
    return servedDiscoveryMetadata(
      discoveryMetadataBody.parse(await response.json()),
    );
  }
}
