import { describe, expect, it } from "vitest";
import { SignOutUseCaseImpl } from "../../../../src/domain/sign-in/use-cases/sign-out-use-case.js";
import {
  RecordingSignInRepo,
  signedOut,
} from "../../../support/sign-in/fake-repo.js";

describe("SignOutUseCaseImpl", () => {
  it.each([["__Secure-better-auth.session_token=xyz.sig"], [undefined]])(
    "signs out the browser session from the cookie %s",
    async (cookie) => {
      const repo = new RecordingSignInRepo();
      const signOut = new SignOutUseCaseImpl(repo);

      const result = await signOut.execute({ cookie });

      expect(result).toEqual(signedOut);
      expect(repo.signOuts).toEqual([cookie]);
    },
  );
});
