import { describe, expect, it } from "vitest";
import { GetJwksUseCaseImpl } from "../../../../src/domain/tokens/use-cases/get-jwks-use-case.js";
import { aJwks, FakeTokensRepo } from "../../../support/tokens/fake-repo.js";

describe("GetJwksUseCaseImpl", () => {
  it("gets the JWKS from the repo", async () => {
    const getJwks = new GetJwksUseCaseImpl(new FakeTokensRepo());

    await expect(getJwks.execute()).resolves.toEqual(aJwks);
  });
});
