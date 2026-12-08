import type {
  MintAccessTokenInput,
  TokenMinterRepo,
} from "../../domain/tokens/token-minter-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

export class BetterAuthTokenMinterRepo implements TokenMinterRepo {
  constructor(private readonly source: BetterAuthSource) {}

  mint({ claims, lifetimeSeconds }: MintAccessTokenInput): Promise<string> {
    return this.source.signAccessToken(
      { ...claims, roles: [...claims.roles] },
      lifetimeSeconds,
    );
  }
}
