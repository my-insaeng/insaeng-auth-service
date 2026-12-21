export type SignInProvider = "google";

export interface SignInStart {
  provider: SignInProvider;
  callbackUrl: string;
  errorCallbackUrl: string;
  resumeQuery: string | undefined;
}

export interface SignInRedirect {
  location: string;
  setCookies: readonly string[];
}

export class InvalidAuthorizationQuery extends Error {
  override readonly name = "InvalidAuthorizationQuery";

  constructor() {
    super("The OAuth authorization request is invalid or has expired");
  }
}
