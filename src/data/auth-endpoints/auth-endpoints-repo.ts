import { z } from "zod";
import type {
  AuthEndpoint,
  DiscoveryDocument,
  DiscoveryMetadata,
} from "../../domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../domain/auth-endpoints/auth-endpoints-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

type RequestMiddleware = (request: Request) => Promise<Request>;
type ResponseMiddleware = (response: Response) => Promise<Response>;

interface EndpointMiddleware<Middleware> {
  readonly endpoint: AuthEndpoint;
  readonly middleware: Middleware;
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

const answerUnknownTokenRevocation: ResponseMiddleware = async (response) =>
  (await rejectsUnknownToken(response))
    ? new Response(null, {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    : response;

const sessionBody = z.looseObject({
  session: z.looseObject({ token: z.string() }),
});

const leaveOutSessionToken: ResponseMiddleware = async (response) => {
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
};

const requestMiddleware: readonly EndpointMiddleware<RequestMiddleware>[] = [];
const responseMiddleware: readonly EndpointMiddleware<ResponseMiddleware>[] = [
  {
    endpoint: { method: "POST", path: "/api/auth/oauth2/revoke" },
    middleware: answerUnknownTokenRevocation,
  },
  {
    endpoint: { method: "GET", path: "/api/auth/get-session" },
    middleware: leaveOutSessionToken,
  },
];

function middlewareFor<Middleware>(
  bindings: readonly EndpointMiddleware<Middleware>[],
  request: Request,
): Middleware[] {
  const { pathname } = new URL(request.url);
  return bindings
    .filter(
      ({ endpoint }) =>
        endpoint.method === request.method && endpoint.path === pathname,
    )
    .map(({ middleware }) => middleware);
}

export class BetterAuthEndpointsRepo implements AuthEndpointsRepo {
  constructor(private readonly source: BetterAuthSource) {}

  async forward(request: Request): Promise<Response> {
    let forwarded = request;
    for (const middleware of middlewareFor(requestMiddleware, request)) {
      forwarded = await middleware(forwarded);
    }
    let response = await this.source.handler(forwarded);
    for (const middleware of middlewareFor(responseMiddleware, request)) {
      response = await middleware(response);
    }
    return response;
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
