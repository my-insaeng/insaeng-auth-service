import { describe, expect, it } from "vitest";
import { StartSignInUseCaseImpl } from "../../../../src/domain/sign-in/use-cases/start-sign-in-use-case.js";
import {
  providerRedirect,
  RecordingSignInRepo,
} from "../../../support/sign-in/fake-repo.js";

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

    expect(result).toEqual(providerRedirect);
    expect(repo.starts).toEqual([
      {
        provider: "google",
        callbackUrl: "https://notes.apps.example.test/inbox",
        errorCallbackUrl: "https://notes.apps.example.test/inbox",
      },
    ]);
  });

  it("passes the provider's signed authorization query on unchanged", async () => {
    const { startSignIn, repo } = buildStartSignIn();
    const oauthQuery = "client_id=notes&exp=1&sig=abc";

    await startSignIn.execute({
      provider: "google",
      redirect: undefined,
      oauthQuery,
    });

    expect(repo.starts).toEqual([
      {
        provider: "google",
        callbackUrl: "https://auth.apps.example.test/",
        errorCallbackUrl: "https://auth.apps.example.test/",
        oauthQuery,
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
