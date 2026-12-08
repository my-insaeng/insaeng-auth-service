import type { AccessTokenClaims } from "./token-entity.js";

export interface MintAccessTokenInput {
  readonly claims: AccessTokenClaims;
  readonly lifetimeSeconds: number;
}

export interface TokenMinterRepo {
  mint(input: MintAccessTokenInput): Promise<string>;
}
