import { findAuthEndpoint, NotFound } from "../auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../auth-endpoints-repo.js";

export interface ForwardAuthEndpointUseCase {
  execute(request: Request): Promise<Response>;
}

export class ForwardAuthEndpointUseCaseImpl implements ForwardAuthEndpointUseCase {
  constructor(private readonly repo: AuthEndpointsRepo) {}

  async execute(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (findAuthEndpoint(request.method, pathname) === undefined) {
      throw new NotFound(request.method, pathname);
    }
    return this.repo.forward(request);
  }
}
