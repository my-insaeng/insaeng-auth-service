import type {
  MintAccessTokenInput,
  TokenMinterRepo,
} from "../../../src/domain/tokens/token-minter-repo.js";

export class FakeTokenMinterRepo implements TokenMinterRepo {
  readonly minted: MintAccessTokenInput[] = [];

  mint(input: MintAccessTokenInput): Promise<string> {
    this.minted.push(input);
    return Promise.resolve(`minted-for-${input.claims.sub}`);
  }
}
