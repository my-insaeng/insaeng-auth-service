import type {
  MintAccessTokenInput,
  TokenMinterRepo,
} from "../../domain/gate/token-minter-repo.js";
import type { BetterAuthTokenSignerSource } from "../sources/better-auth/better-auth-token-signer-source.js";

export class BetterAuthTokenMinterRepo implements TokenMinterRepo {
  constructor(private readonly source: BetterAuthTokenSignerSource) {}

  mint({ claims, lifetimeSeconds }: MintAccessTokenInput): Promise<string> {
    return this.source.signAccessToken(
      { ...claims, roles: [...claims.roles] },
      lifetimeSeconds,
    );
  }
}
