import type { SignInRedirect, SignInStart } from "./sign-in-entity.js";

export interface SignInRepo {
  start(signIn: SignInStart): Promise<SignInRedirect>;
}
