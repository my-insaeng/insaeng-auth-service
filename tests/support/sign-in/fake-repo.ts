import type {
  SignInRedirect,
  SignInStart,
} from "../../../src/domain/sign-in/sign-in-entity.js";
import type { SignInRepo } from "../../../src/domain/sign-in/sign-in-repo.js";

export const providerRedirect: SignInRedirect = {
  location: "https://accounts.google.com/o/oauth2/v2/auth?state=abc",
  setCookies: ["__Secure-better-auth.state=abc; Path=/; HttpOnly; Secure"],
};

export class RecordingSignInRepo implements SignInRepo {
  readonly starts: SignInStart[] = [];

  start(signIn: SignInStart): Promise<SignInRedirect> {
    this.starts.push(signIn);
    return Promise.resolve(providerRedirect);
  }
}
