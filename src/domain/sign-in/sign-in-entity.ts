export type SignInProvider = "google";

export interface SignInStart {
  provider: SignInProvider;
  callbackUrl: string;
  errorCallbackUrl: string;
  oauthQuery: string | undefined;
}

export interface SignInRedirect {
  location: string;
  setCookies: readonly string[];
}
