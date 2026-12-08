import type { Jwks } from "../../../src/domain/tokens/token-entity.js";
import type {
  MintAccessTokenInput,
  TokenMinterRepo,
} from "../../../src/domain/tokens/token-minter-repo.js";
import type { TokensRepo } from "../../../src/domain/tokens/tokens-repo.js";

export class FakeTokenMinterRepo implements TokenMinterRepo {
  readonly minted: MintAccessTokenInput[] = [];

  mint(input: MintAccessTokenInput): Promise<string> {
    this.minted.push(input);
    return Promise.resolve(`minted-for-${input.claims.sub}`);
  }
}

export const aJwks: Jwks = {
  keys: [{ kid: "key-1", kty: "OKP", alg: "EdDSA", crv: "Ed25519", x: "abc" }],
};

export class FakeTokensRepo implements TokensRepo {
  readonly issuedForCookieHeaders: string[] = [];

  constructor(
    private readonly tokensByCookieHeader: Record<string, string> = {},
  ) {}

  findJwks(): Promise<Jwks> {
    return Promise.resolve(aJwks);
  }

  issueForCookieHeader(cookieHeader: string): Promise<string | undefined> {
    this.issuedForCookieHeaders.push(cookieHeader);
    return Promise.resolve(this.tokensByCookieHeader[cookieHeader]);
  }
}
