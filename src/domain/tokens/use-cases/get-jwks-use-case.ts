import type { Jwks } from "../token-entity.js";
import type { TokensRepo } from "../tokens-repo.js";

export interface GetJwksUseCase {
  execute(): Promise<Jwks>;
}

export class GetJwksUseCaseImpl implements GetJwksUseCase {
  constructor(private readonly repo: TokensRepo) {}

  execute(): Promise<Jwks> {
    return this.repo.findJwks();
  }
}
