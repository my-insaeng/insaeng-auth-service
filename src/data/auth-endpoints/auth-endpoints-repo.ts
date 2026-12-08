import type { AuthEndpointsRepo } from "../../domain/auth-endpoints/auth-endpoints-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

export class BetterAuthEndpointsRepo implements AuthEndpointsRepo {
  constructor(private readonly source: BetterAuthSource) {}

  forward(request: Request): Promise<Response> {
    return this.source.handler(request);
  }
}
