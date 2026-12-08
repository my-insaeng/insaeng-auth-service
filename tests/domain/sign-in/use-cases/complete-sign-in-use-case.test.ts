import { describe, expect, it } from "vitest";
import { CompleteSignInUseCaseImpl } from "../../../../src/domain/sign-in/use-cases/complete-sign-in-use-case.js";
import {
  completedRedirect,
  RecordingSignInRepo,
} from "../../../support/sign-in/fake-repo.js";

describe("CompleteSignInUseCaseImpl", () => {
  it("completes the provider callback with the browser's cookies and returns the redirect", async () => {
    const repo = new RecordingSignInRepo();
    const completeSignIn = new CompleteSignInUseCaseImpl(repo);
    const callback = {
      provider: "google" as const,
      cookie: "__Secure-better-auth.state=abc.sig",
      query: { code: "code-1", state: "abc" },
    };

    const result = await completeSignIn.execute(callback);

    expect(result).toEqual(completedRedirect);
    expect(repo.completions).toEqual([callback]);
  });
});
