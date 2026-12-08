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

export interface SignInCallback {
  provider: SignInProvider;
  cookie: string | undefined;
  query: Readonly<Record<string, string | undefined>>;
}

export interface SignOutResult {
  setCookies: readonly string[];
}
