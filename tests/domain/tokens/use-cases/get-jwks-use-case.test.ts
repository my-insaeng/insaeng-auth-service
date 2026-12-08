import { describe, expect, it } from "vitest";
import type { Jwks } from "../../../../src/domain/tokens/token-entity.js";
import type { TokensRepo } from "../../../../src/domain/tokens/tokens-repo.js";
import { GetJwksUseCaseImpl } from "../../../../src/domain/tokens/use-cases/get-jwks-use-case.js";

const jwks: Jwks = {
  keys: [{ kid: "key-1", kty: "OKP", alg: "EdDSA", crv: "Ed25519", x: "abc" }],
};

class StubTokensRepo implements TokensRepo {
  findJwks(): Promise<Jwks> {
    return Promise.resolve(jwks);
  }
}

describe("GetJwksUseCaseImpl", () => {
  it("gets the JWKS from the repo", async () => {
    const getJwks = new GetJwksUseCaseImpl(new StubTokensRepo());

    await expect(getJwks.execute()).resolves.toEqual(jwks);
  });
});
