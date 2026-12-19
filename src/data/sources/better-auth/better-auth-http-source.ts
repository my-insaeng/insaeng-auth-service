import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import type {
  BetterAuth,
  BetterAuthInstanceSource,
} from "./better-auth-instance-source.js";

export interface BetterAuthHttpSource {
  handler(request: Request): Promise<Response>;
  authServerMetadata(request: Request): Promise<Response>;
  openIdConfiguration(request: Request): Promise<Response>;
}

export class PostgresBetterAuthHttpSource implements BetterAuthHttpSource {
  private readonly auth: BetterAuth;

  constructor(instance: BetterAuthInstanceSource) {
    this.auth = instance.auth;
  }

  handler(request: Request): Promise<Response> {
    return this.auth.handler(request);
  }

  authServerMetadata(request: Request): Promise<Response> {
    return oauthProviderAuthServerMetadata(this.auth)(request);
  }

  openIdConfiguration(request: Request): Promise<Response> {
    return oauthProviderOpenIdConfigMetadata(this.auth)(request);
  }
}
