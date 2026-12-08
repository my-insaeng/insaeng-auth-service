export type SignInProvider = "google";

export interface SignInStart {
  provider: SignInProvider;
  callbackUrl: string;
  errorCallbackUrl: string;
}

export interface SignInRedirect {
  location: string;
  setCookies: readonly string[];
}
