import { APIError } from "better-auth/api";
import type {
  BetterAuth,
  BetterAuthInstanceSource,
} from "./better-auth-instance-source.js";

export type BetterAuthSession = NonNullable<
  Awaited<ReturnType<BetterAuth["api"]["getSession"]>>
>;

export interface BetterAuthSocialSignIn {
  provider: "google";
  callbackURL: string;
  errorCallbackURL: string;
  oauth_query?: string | undefined;
}
export interface BetterAuthSessionWithCookies {
  session: BetterAuthSession | null;
  setCookies: string[];
}
export interface BetterAuthRedirect {
  url: string;
  setCookies: string[];
}

export interface BetterAuthSignInSource {
  signInSocial(
    signIn: BetterAuthSocialSignIn,
  ): Promise<BetterAuthRedirect | null>;
  getSessionWithCookies(
    headers: Headers,
  ): Promise<BetterAuthSessionWithCookies>;
}

function isInvalidSignedQuery(error: unknown): boolean {
  return (
    error instanceof APIError &&
    error.status === "BAD_REQUEST" &&
    error.body?.error === "invalid_signature"
  );
}

export class PostgresBetterAuthSignInSource implements BetterAuthSignInSource {
  private readonly auth: BetterAuth;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
  }

  async signInSocial(
    signIn: BetterAuthSocialSignIn,
  ): Promise<BetterAuthRedirect | null> {
    try {
      const { headers, response } = await this.auth.api.signInSocial({
        body: signIn,
        returnHeaders: true,
      });
      if (response.url === undefined) {
        throw new Error(
          `better-auth gave no sign-in URL for ${signIn.provider}`,
        );
      }
      return { url: response.url, setCookies: headers.getSetCookie() };
    } catch (error) {
      if (isInvalidSignedQuery(error)) {
        return null;
      }
      throw error;
    }
  }

  async getSessionWithCookies(
    headers: Headers,
  ): Promise<BetterAuthSessionWithCookies> {
    const { headers: responseHeaders, response } =
      await this.auth.api.getSession({ headers, returnHeaders: true });
    return { session: response, setCookies: responseHeaders.getSetCookie() };
  }
}
