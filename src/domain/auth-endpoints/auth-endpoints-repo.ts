import type {
  AuthEndpoint,
  DiscoveryDocument,
  DiscoveryMetadata,
} from "./auth-endpoint-entity.js";

export interface AuthEndpointsRepo {
  endpoints(): readonly AuthEndpoint[];
  forward(request: Request): Promise<Response>;
  discoveryMetadata(
    document: DiscoveryDocument,
    request: Request,
  ): Promise<DiscoveryMetadata>;
}
