import type {
  DiscoveryDocument,
  DiscoveryMetadata,
} from "./auth-endpoint-entity.js";

export interface AuthEndpointsRepo {
  forward(request: Request): Promise<Response>;
  discoveryMetadata(
    document: DiscoveryDocument,
    request: Request,
  ): Promise<DiscoveryMetadata>;
}
