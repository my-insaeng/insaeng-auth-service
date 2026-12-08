import { z } from "zod";
import type {
  DiscoveryDocument,
  DiscoveryMetadata,
} from "../../domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../domain/auth-endpoints/auth-endpoints-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

const discoveryMetadataBody = z.record(z.string(), z.unknown());

export class BetterAuthEndpointsRepo implements AuthEndpointsRepo {
  constructor(private readonly source: BetterAuthSource) {}

  forward(request: Request): Promise<Response> {
    return this.source.handler(request);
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
