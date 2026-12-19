import { createAuthData, type AuthData } from "@insaeng/auth";
import type { Principal } from "@insaeng/auth/domain";
import type {
  BearerVerifyInput,
  BearerVerifyRepo,
} from "../../domain/gate/bearer-verify-repo.js";
import type { BetterAuthKeysSource } from "../sources/better-auth/better-auth-keys-source.js";

type AudienceAuthRepo = AuthData["authRepo"];

export interface LocalBearerVerifyRepoOptions {
  source: Pick<BetterAuthKeysSource, "getVerificationKey">;
  issuer: string;
  authzDir: string;
}

export class LocalBearerVerifyRepo implements BearerVerifyRepo {
  private readonly authReposByAudience = new Map<string, AudienceAuthRepo>();

  constructor(private readonly options: LocalBearerVerifyRepoOptions) {}

  verify({
    token,
    audience,
  }: BearerVerifyInput): Promise<Principal | undefined> {
    return this.authRepoFor(audience).findPrincipal(token);
  }

  private authRepoFor(audience: string): AudienceAuthRepo {
    const cached = this.authReposByAudience.get(audience);
    if (cached !== undefined) {
      return cached;
    }
    const { source, issuer, authzDir } = this.options;
    const { authRepo } = createAuthData({
      keys: (header, token) => source.getVerificationKey(header, token),
      issuer,
      audience,
      authzDir,
    });
    this.authReposByAudience.set(audience, authRepo);
    return authRepo;
  }
}
