import type { AccessTokenClaims } from "../tokens/token-entity.js";

export interface MintAccessTokenInput {
  readonly claims: AccessTokenClaims;
  readonly lifetimeSeconds: number;
}

export interface TokenMinterRepo {
  mint(input: MintAccessTokenInput): Promise<string>;
}
