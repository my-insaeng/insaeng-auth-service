import type { AuthEndpointsRepo } from "../auth-endpoints-repo.js";

export interface ForwardAuthEndpointUseCase {
  execute(request: Request): Promise<Response>;
}

export class ForwardAuthEndpointUseCaseImpl implements ForwardAuthEndpointUseCase {
  constructor(private readonly repo: AuthEndpointsRepo) {}

  async execute(request: Request): Promise<Response> {
    return this.repo.forward(request);
  }
}
