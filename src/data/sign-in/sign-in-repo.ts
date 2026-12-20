import {
  InvalidAuthorizationQuery,
  type SignInRedirect,
  type SignInStart,
} from "../../domain/sign-in/sign-in-entity.js";
import type { SignInRepo } from "../../domain/sign-in/sign-in-repo.js";
import type { BetterAuthSignInSource } from "../sources/better-auth/better-auth-sign-in-source.js";

export class BetterAuthSignInRepo implements SignInRepo {
  constructor(private readonly source: BetterAuthSignInSource) {}

  async start({
    provider,
    callbackUrl,
    errorCallbackUrl,
    oauthQuery,
  }: SignInStart): Promise<SignInRedirect> {
    const started = await this.source.signInSocial({
      provider,
      callbackURL: callbackUrl,
      errorCallbackURL: errorCallbackUrl,
      oauth_query: oauthQuery,
    });
    if (started === null) {
      throw new InvalidAuthorizationQuery();
    }
    return { location: started.url, setCookies: started.setCookies };
  }
}
