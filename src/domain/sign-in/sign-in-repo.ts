import type {
  SignInCallback,
  SignInRedirect,
  SignInStart,
  SignOutResult,
} from "./sign-in-entity.js";

export interface SignInRepo {
  start(signIn: SignInStart): Promise<SignInRedirect>;
  complete(callback: SignInCallback): Promise<SignInRedirect>;
  signOut(cookie: string | undefined): Promise<SignOutResult>;
}
