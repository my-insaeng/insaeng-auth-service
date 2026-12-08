import type { Jwks, PublicJwk } from "../../domain/tokens/token-entity.js";
import type { TokensRepo } from "../../domain/tokens/tokens-repo.js";
import type {
  BetterAuthJwks,
  BetterAuthSource,
} from "../sources/better-auth/better-auth-source.js";

type BetterAuthJwk = BetterAuthJwks["keys"][number];

export class BetterAuthTokensRepo implements TokensRepo {
  constructor(private readonly source: BetterAuthSource) {}

  async findJwks(): Promise<Jwks> {
    const { keys } = await this.source.getJwks();
    return { keys: keys.map(toPublicJwk) };
  }
}

function toPublicJwk(key: BetterAuthJwk): PublicJwk {
  const { kid, kty, alg } = key;
  if (kid === undefined || kty === undefined || alg === undefined) {
    throw new Error("better-auth gave a JWK without a kid, kty or alg");
  }
  return {
    kid,
    kty,
    alg,
    ...(key.crv === undefined ? {} : { crv: key.crv }),
    ...(key.x === undefined ? {} : { x: key.x }),
  };
}
