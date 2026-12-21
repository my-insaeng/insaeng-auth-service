import {
  InvalidAuthorizationQuery,
  type SignInRedirect,
  type SignInStart,
} from "../../domain/sign-in/sign-in-entity.js";
import type { SignInRepo } from "../../domain/sign-in/sign-in-repo.js";
import type { BetterAuthSignInSource } from "../sources/better-auth/better-auth-sign-in-source.js";

function signedAuthorizationQuery(
  resumeQuery: string | undefined,
): string | undefined {
  const query = new URLSearchParams(resumeQuery);
  if (!query.has("sig")) {
    return undefined;
  }
  query.delete("redirect");
  return query.toString();
}

export class BetterAuthSignInRepo implements SignInRepo {
  constructor(private readonly source: BetterAuthSignInSource) {}

  async start({
    provider,
    callbackUrl,
    errorCallbackUrl,
    resumeQuery,
  }: SignInStart): Promise<SignInRedirect> {
    const started = await this.source.signInSocial({
      provider,
      callbackURL: callbackUrl,
      errorCallbackURL: errorCallbackUrl,
      oauth_query: signedAuthorizationQuery(resumeQuery),
    });
    if (started === null) {
      throw new InvalidAuthorizationQuery();
    }
    return { location: started.url, setCookies: started.setCookies };
  }
}
