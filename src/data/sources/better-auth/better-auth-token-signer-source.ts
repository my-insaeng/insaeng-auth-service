import type {
  BetterAuth,
  BetterAuthInstanceSource,
} from "./better-auth-instance-source.js";
import type { SignedAccessTokenClaims } from "./insaeng-plugin-source.js";

export interface BetterAuthTokenSignerSource {
  signAccessToken(
    claims: SignedAccessTokenClaims,
    lifetimeSeconds: number,
  ): Promise<string>;
}

export class PostgresBetterAuthTokenSignerSource implements BetterAuthTokenSignerSource {
  private readonly auth: BetterAuth;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
  }

  async signAccessToken(
    claims: SignedAccessTokenClaims,
    lifetimeSeconds: number,
  ): Promise<string> {
    const { token } = await this.auth.api.insaengSignAccessToken({
      body: { claims, lifetimeSeconds },
    });
    return token;
  }
}
