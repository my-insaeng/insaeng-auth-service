import { z } from "zod";
import type {
  AuthEndpoint,
  DiscoveryDocument,
  DiscoveryMetadata,
} from "../../domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../domain/auth-endpoints/auth-endpoints-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

type ForwardToProvider = (request: Request) => Promise<Response>;

type AuthEndpointMiddleware = (
  request: Request,
  next: ForwardToProvider,
) => Promise<Response>;

interface AuthEndpointMiddlewareBinding {
  readonly endpoint: AuthEndpoint;
  readonly middleware: AuthEndpointMiddleware;
}

const discoveryMetadataBody = z.record(z.string(), z.unknown());
const providerErrorBody = z.object({ error_description: z.string() });
const unknownTokenDescriptions: ReadonlySet<string> = new Set([
  "token not found",
  "refresh token not found",
  "refresh token revoked",
  "Invalid access token",
]);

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

const answerUnknownTokenRevocation: AuthEndpointMiddleware = async (
  request,
  next,
) => {
  const response = await next(request);
  if (!(await rejectsUnknownToken(response))) {
    return response;
  }
  return new Response(null, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
};

const middlewareBindings: readonly AuthEndpointMiddlewareBinding[] = [
  {
    endpoint: { method: "POST", path: "/api/auth/oauth2/revoke" },
    middleware: answerUnknownTokenRevocation,
  },
];

function middlewareFor(request: Request): AuthEndpointMiddleware | undefined {
  const { pathname } = new URL(request.url);
  return middlewareBindings.find(
    ({ endpoint }) =>
      endpoint.method === request.method && endpoint.path === pathname,
  )?.middleware;
}

export class BetterAuthEndpointsRepo implements AuthEndpointsRepo {
  constructor(private readonly source: BetterAuthSource) {}

  forward(request: Request): Promise<Response> {
    const forwardToProvider: ForwardToProvider = (forwarded) =>
      this.source.handler(forwarded);
    const middleware = middlewareFor(request);
    return middleware === undefined
      ? forwardToProvider(request)
      : middleware(request, forwardToProvider);
  }

  async discoveryMetadata(
    document: DiscoveryDocument,
    request: Request,
  ): Promise<DiscoveryMetadata> {
    const response =
      document === "openid-configuration"
        ? await this.source.openIdConfiguration(request)
        : await this.source.authServerMetadata(request);
    return discoveryMetadataBody.parse(await response.json());
  }
}
