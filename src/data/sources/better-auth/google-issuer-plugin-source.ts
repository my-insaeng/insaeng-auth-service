import type { AuthContext, BetterAuthPlugin } from "better-auth";
import {
  type OAuthProvider,
  refreshAccessToken,
  validateAuthorizationCode,
  verifyProviderIdToken,
} from "better-auth/oauth2";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";

const googleProviderId = "google";
const googleIdTokenAlgorithms = ["RS256"];
const googleIdTokenMaxAge = "1h";

const discoveryDocumentSchema = z.object({
  issuer: z.string().min(1),
  authorization_endpoint: z.url(),
  token_endpoint: z.url(),
  jwks_uri: z.url(),
});

interface IssuerEndpoints {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwks: JWTVerifyGetKey;
}

export interface GoogleIssuerPluginOptions {
  issuerUrl: string;
  googleClientId: string;
}

export class GoogleIssuerPluginSource implements BetterAuthPlugin {
  readonly id = "insaeng-google-issuer";
  private discovered: Promise<IssuerEndpoints> | undefined;

  constructor(readonly options: GoogleIssuerPluginOptions) {}

  init(context: AuthContext) {
    return {
      context: {
        socialProviders: context.socialProviders.map((provider) =>
          provider.id === googleProviderId ? this.atIssuer(provider) : provider,
        ),
      },
    };
  }

  private atIssuer(google: OAuthProvider): OAuthProvider {
    const providerOptions = google.options ?? {};
    const issuerGoogle: OAuthProvider = {
      ...google,
      createAuthorizationURL: async (data) => {
        const [googleUrl, { authorizationEndpoint }] = await Promise.all([
          google.createAuthorizationURL(data),
          this.issuerEndpoints(),
        ]);
        const url = new URL(authorizationEndpoint);
        url.search = googleUrl.search;
        return url;
      },
      validateAuthorizationCode: async (data) =>
        validateAuthorizationCode({
          ...data,
          options: providerOptions,
          tokenEndpoint: (await this.issuerEndpoints()).tokenEndpoint,
        }),
      refreshAccessToken: async (refreshToken) =>
        refreshAccessToken({
          refreshToken,
          options: providerOptions,
          tokenEndpoint: (await this.issuerEndpoints()).tokenEndpoint,
        }),
      idToken: {
        verify: (idToken, nonce) => this.verifiesIdToken(idToken, nonce),
      },
      getUserInfo: async (tokens) => {
        const verified =
          tokens.idToken !== undefined &&
          (await verifyProviderIdToken(
            issuerGoogle,
            tokens.idToken,
            tokens.expectedIdTokenNonce,
          ));
        return verified ? google.getUserInfo(tokens) : null;
      },
    };
    return issuerGoogle;
  }

  private async verifiesIdToken(
    idToken: string,
    nonce: string | undefined,
  ): Promise<boolean> {
    const { issuer, jwks } = await this.issuerEndpoints();
    const { payload } = await jwtVerify(idToken, jwks, {
      issuer,
      audience: this.options.googleClientId,
      algorithms: googleIdTokenAlgorithms,
      maxTokenAge: googleIdTokenMaxAge,
    });
    return nonce === undefined || payload.nonce === nonce;
  }

  private issuerEndpoints(): Promise<IssuerEndpoints> {
    this.discovered ??= this.discover().catch((error: unknown) => {
      this.discovered = undefined;
      throw error;
    });
    return this.discovered;
  }

  private async discover(): Promise<IssuerEndpoints> {
    const issuerUrl = this.options.issuerUrl.replace(/\/$/, "");
    const response = await fetch(
      `${issuerUrl}/.well-known/openid-configuration`,
    );
    if (!response.ok) {
      throw new Error(
        `OpenID discovery at ${issuerUrl} answered ${response.status.toString()}`,
      );
    }
    const document = discoveryDocumentSchema.parse(await response.json());
    return {
      issuer: document.issuer,
      authorizationEndpoint: document.authorization_endpoint,
      tokenEndpoint: document.token_endpoint,
      jwks: createRemoteJWKSet(new URL(document.jwks_uri)),
    };
  }
}
