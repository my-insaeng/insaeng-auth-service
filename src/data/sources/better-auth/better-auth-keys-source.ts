import {
  createLocalJWKSet,
  errors,
  type CryptoKey,
  type FlattenedJWSInput,
  type JWSHeaderParameters,
} from "jose";
import type {
  BetterAuth,
  BetterAuthInstanceSource,
} from "./better-auth-instance-source.js";

const verificationKeysMaxAgeMs = 5 * 60 * 1000;

export type BetterAuthJwks = Awaited<ReturnType<BetterAuth["api"]["getJwks"]>>;

export interface BetterAuthKeysSource {
  getJwks(): Promise<BetterAuthJwks>;
  getVerificationKey(
    header: JWSHeaderParameters,
    token: FlattenedJWSInput,
  ): Promise<CryptoKey>;
}

export class PostgresBetterAuthKeysSource implements BetterAuthKeysSource {
  private readonly auth: BetterAuth;
  private verificationKeys = createLocalJWKSet({ keys: [] });
  private verificationKeysFetchedAt = Number.NEGATIVE_INFINITY;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
  }

  getJwks(): Promise<BetterAuthJwks> {
    return this.auth.api.getJwks();
  }

  async getVerificationKey(
    header: JWSHeaderParameters,
    token: FlattenedJWSInput,
  ): Promise<CryptoKey> {
    if (
      Date.now() - this.verificationKeysFetchedAt >=
      verificationKeysMaxAgeMs
    ) {
      await this.refetchVerificationKeys();
    }
    try {
      return await this.verificationKeys(header, token);
    } catch (error) {
      if (!(error instanceof errors.JWKSNoMatchingKey)) {
        throw error;
      }
      await this.refetchVerificationKeys();
      return this.verificationKeys(header, token);
    }
  }

  private async refetchVerificationKeys(): Promise<void> {
    this.verificationKeys = createLocalJWKSet(await this.getJwks());
    this.verificationKeysFetchedAt = Date.now();
  }
}
