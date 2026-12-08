import { describe, expect, it } from "vitest";
import type {
  SignInRedirect,
  SignInStart,
} from "../../../../src/domain/sign-in/sign-in-entity.js";
import type { SignInRepo } from "../../../../src/domain/sign-in/sign-in-repo.js";
import { StartSignInUseCaseImpl } from "../../../../src/domain/sign-in/use-cases/start-sign-in-use-case.js";

const redirect: SignInRedirect = {
  location: "https://accounts.google.com/o/oauth2/v2/auth?state=abc",
  setCookies: ["__Secure-better-auth.state=abc; Path=/; HttpOnly; Secure"],
};

class RecordingSignInRepo implements SignInRepo {
  readonly starts: SignInStart[] = [];

  start(signIn: SignInStart): Promise<SignInRedirect> {
    this.starts.push(signIn);
    return Promise.resolve(redirect);
  }
}

function buildStartSignIn() {
  const repo = new RecordingSignInRepo();
  const startSignIn = new StartSignInUseCaseImpl(repo, {
    parentDomain: "apps.example.test",
    fallback: "https://auth.apps.example.test/",
  });
  return { startSignIn, repo };
}

describe("StartSignInUseCaseImpl", () => {
  it("starts sign-in back to an allowed redirect and returns the provider redirect", async () => {
    const { startSignIn, repo } = buildStartSignIn();

    const result = await startSignIn.execute({
      provider: "google",
      redirect: "https://notes.apps.example.test/inbox",
    });

    expect(result).toEqual(redirect);
    expect(repo.starts).toEqual([
      {
        provider: "google",
        callbackUrl: "https://notes.apps.example.test/inbox",
        errorCallbackUrl: "https://notes.apps.example.test/inbox",
      },
    ]);
  });

  it.each([
    undefined,
    "/inbox",
    "http://notes.apps.example.test/",
    "https://evil.example.test/",
  ])("returns to the fallback for the redirect %s", async (target) => {
    const { startSignIn, repo } = buildStartSignIn();

    await startSignIn.execute({ provider: "google", redirect: target });

    expect(repo.starts).toEqual([
      {
        provider: "google",
        callbackUrl: "https://auth.apps.example.test/",
        errorCallbackUrl: "https://auth.apps.example.test/",
      },
    ]);
  });
});
