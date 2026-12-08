import type {
  SignInCallback,
  SignInRedirect,
  SignInStart,
  SignOutResult,
} from "../../../src/domain/sign-in/sign-in-entity.js";
import type { SignInRepo } from "../../../src/domain/sign-in/sign-in-repo.js";

export const providerRedirect: SignInRedirect = {
  location: "https://accounts.google.com/o/oauth2/v2/auth?state=abc",
  setCookies: ["__Secure-better-auth.state=abc; Path=/; HttpOnly; Secure"],
};

export const completedRedirect: SignInRedirect = {
  location: "https://notes.apps.example.test/inbox",
  setCookies: ["__Secure-better-auth.session_token=xyz; Path=/; HttpOnly"],
};

export const signedOut: SignOutResult = {
  setCookies: ["__Secure-better-auth.session_token=; Max-Age=0; Path=/"],
};

export class RecordingSignInRepo implements SignInRepo {
  readonly starts: SignInStart[] = [];
  readonly completions: SignInCallback[] = [];
  readonly signOuts: (string | undefined)[] = [];

  start(signIn: SignInStart): Promise<SignInRedirect> {
    this.starts.push(signIn);
    return Promise.resolve(providerRedirect);
  }

  complete(callback: SignInCallback): Promise<SignInRedirect> {
    this.completions.push(callback);
    return Promise.resolve(completedRedirect);
  }

  signOut(cookie: string | undefined): Promise<SignOutResult> {
    this.signOuts.push(cookie);
    return Promise.resolve(signedOut);
  }
}
