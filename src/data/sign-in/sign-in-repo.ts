import type {
  SignInCallback,
  SignInRedirect,
  SignInStart,
  SignOutResult,
} from "../../domain/sign-in/sign-in-entity.js";
import type { SignInRepo } from "../../domain/sign-in/sign-in-repo.js";
import type { BetterAuthSource } from "../sources/better-auth/better-auth-source.js";

function cookieHeaders(cookie: string | undefined): Headers {
  return new Headers(cookie === undefined ? {} : { cookie });
}

export class BetterAuthSignInRepo implements SignInRepo {
  constructor(private readonly source: BetterAuthSource) {}

  async start({
    provider,
    callbackUrl,
    errorCallbackUrl,
  }: SignInStart): Promise<SignInRedirect> {
    const { url, setCookies } = await this.source.signInSocial({
      provider,
      callbackURL: callbackUrl,
      errorCallbackURL: errorCallbackUrl,
    });
    return { location: url, setCookies };
  }

  async complete({
    provider,
    cookie,
    query,
  }: SignInCallback): Promise<SignInRedirect> {
    const { url, setCookies } = await this.source.callbackOAuth({
      providerId: provider,
      query: { ...query },
      headers: cookieHeaders(cookie),
    });
    return { location: url, setCookies };
  }

  async signOut(cookie: string | undefined): Promise<SignOutResult> {
    const setCookies = await this.source.signOut(cookieHeaders(cookie));
    return { setCookies };
  }
}
