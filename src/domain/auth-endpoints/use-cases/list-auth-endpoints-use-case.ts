import type { AuthEndpoint } from "../auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../auth-endpoints-repo.js";

export interface ListAuthEndpointsUseCase {
  execute(): readonly AuthEndpoint[];
}

export class ListAuthEndpointsUseCaseImpl implements ListAuthEndpointsUseCase {
  constructor(private readonly repo: AuthEndpointsRepo) {}

  execute(): readonly AuthEndpoint[] {
    return this.repo.endpoints();
  }
}
