import {
  type DiscoveryDocument,
  type DiscoveryMetadata,
  servedDiscoveryMetadata,
} from "../auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../auth-endpoints-repo.js";

export interface GetDiscoveryMetadataInput {
  readonly document: DiscoveryDocument;
  readonly request: Request;
}

export interface GetDiscoveryMetadataUseCase {
  execute(input: GetDiscoveryMetadataInput): Promise<DiscoveryMetadata>;
}

export class GetDiscoveryMetadataUseCaseImpl implements GetDiscoveryMetadataUseCase {
  constructor(private readonly repo: AuthEndpointsRepo) {}

  async execute({
    document,
    request,
  }: GetDiscoveryMetadataInput): Promise<DiscoveryMetadata> {
    return servedDiscoveryMetadata(
      await this.repo.discoveryMetadata(document, request),
    );
  }
}
