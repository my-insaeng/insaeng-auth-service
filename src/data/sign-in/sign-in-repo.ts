import type {
  SignInRedirect,
  SignInStart,
} from "../../domain/sign-in/sign-in-entity.js";
import type { SignInRepo } from "../../domain/sign-in/sign-in-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

export class BetterAuthSignInRepo implements SignInRepo {
  constructor(private readonly source: BetterAuthSource) {}

  async start({
    provider,
    callbackUrl,
    errorCallbackUrl,
    oauthQuery,
  }: SignInStart): Promise<SignInRedirect> {
    const { url, setCookies } = await this.source.signInSocial({
      provider,
      callbackURL: callbackUrl,
      errorCallbackURL: errorCallbackUrl,
      oauth_query: oauthQuery,
    });
    return { location: url, setCookies };
  }
}
