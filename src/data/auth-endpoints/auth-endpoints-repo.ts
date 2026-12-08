import { z } from "zod";
import type {
  DiscoveryDocument,
  DiscoveryMetadata,
} from "../../domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../domain/auth-endpoints/auth-endpoints-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

const discoveryMetadataBody = z.record(z.string(), z.unknown());
const providerErrorBody = z.object({ error_description: z.string() });
const revocationPath = "/api/auth/oauth2/revoke";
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

function revokedResponse(): Response {
  return new Response(null, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

export class BetterAuthEndpointsRepo implements AuthEndpointsRepo {
  constructor(private readonly source: BetterAuthSource) {}

  async forward(request: Request): Promise<Response> {
    const response = await this.source.handler(request);
    const revokesToken = new URL(request.url).pathname === revocationPath;
    if (revokesToken && (await rejectsUnknownToken(response))) {
      return revokedResponse();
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
