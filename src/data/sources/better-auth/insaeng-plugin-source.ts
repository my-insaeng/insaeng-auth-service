import { randomUUID } from "node:crypto";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { validatePublicClientJwks } from "@better-auth/oauth-provider/internal";
import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";
import { signJWT } from "better-auth/plugins/jwt";
import { z } from "zod";

const systemRole = "insaeng-system";

const clientJwksSchema = z.object({
  keys: z.array(z.record(z.string(), z.unknown())),
});

export type ClientJwks = z.infer<typeof clientJwksSchema>;

const accessTokenClaimsSchema = z.object({
  sub: z.string().min(1),
  aud: z.string().min(1),
  roles: z.array(z.string()),
  email: z.string().optional(),
  name: z.string().optional(),
  client_id: z.string().optional(),
});

export type SignedAccessTokenClaims = z.infer<typeof accessTokenClaimsSchema>;

export interface InsaengPluginOptions {
  systemUserId: string;
  issuer: string;
}

async function consentRefusalUrl(
  signedQuery: string,
  secret: string,
  issuer: string,
): Promise<URL> {
  const query = new URLSearchParams(signedQuery);
  const redirectUri = query.get("redirect_uri");
  if (
    redirectUri === null ||
    !URL.canParse(redirectUri) ||
    !(await verifyOAuthQueryParams(signedQuery, secret))
  ) {
    throw new APIError("BAD_REQUEST", {
      error: "invalid_request",
      error_description:
        "the signed authorization query is tampered or expired",
    });
  }
  const refusal = new URL(redirectUri);
  refusal.searchParams.set("error", "consent_required");
  refusal.searchParams.set(
    "error_description",
    "consent is not offered; omit prompt=consent",
  );
  const state = query.get("state");
  if (state !== null) {
    refusal.searchParams.set("state", state);
  }
  refusal.searchParams.set("iss", issuer);
  return refusal;
}

export class InsaengPluginSource implements BetterAuthPlugin {
  static readonly consentRequiredPath = "/insaeng/consent-required";
  static readonly systemRole = systemRole;

  readonly id = "insaeng";

  constructor(readonly options: InsaengPluginOptions) {}

  readonly endpoints = {
    insaengConsentRequired: createAuthEndpoint(
      InsaengPluginSource.consentRequiredPath,
      { method: "GET", requireRequest: true },
      async (ctx) => {
        const refusal = await consentRefusalUrl(
          new URL(ctx.request.url).search.slice(1),
          ctx.context.secret,
          this.options.issuer,
        );
        throw ctx.redirect(refusal.toString());
      },
    ),
    insaengSystemSession: createAuthEndpoint(
      "/insaeng/system-session",
      { method: "POST", metadata: { SERVER_ONLY: true } },
      async (ctx) => {
        const { systemUserId } = this.options;
        await this.ensureSystemUser(ctx.context);
        const session =
          await ctx.context.internalAdapter.createSession(systemUserId);
        const signature = await makeSignature(
          session.token,
          ctx.context.secret,
        );
        const value = encodeURIComponent(`${session.token}.${signature}`);
        return ctx.json({
          cookie: `${ctx.context.authCookies.sessionToken.name}=${value}`,
          expiresAt: session.expiresAt,
        });
      },
    ),
    insaengReplaceClientJwks: createAuthEndpoint(
      "/insaeng/replace-client-jwks",
      {
        method: "POST",
        body: z.object({ clientId: z.string(), jwks: clientJwksSchema }),
        metadata: { SERVER_ONLY: true },
      },
      async (ctx) => {
        const checked = validatePublicClientJwks(ctx.body.jwks);
        if (!checked.valid) {
          throw new APIError("BAD_REQUEST", {
            error: "invalid_client_metadata",
            error_description: checked.error,
          });
        }
        const updated = await ctx.context.adapter.update({
          model: "oauthClient",
          where: [{ field: "clientId", value: ctx.body.clientId }],
          update: { jwks: JSON.stringify(checked.jwks), updatedAt: new Date() },
        });
        if (updated === null) {
          throw new APIError("NOT_FOUND", { error: "invalid_client" });
        }
        return ctx.json({ clientId: ctx.body.clientId });
      },
    ),
    insaengSignAccessToken: createAuthEndpoint(
      "/insaeng/sign-access-token",
      {
        method: "POST",
        body: z.object({
          claims: accessTokenClaimsSchema,
          lifetimeSeconds: z.number().int().positive(),
        }),
        metadata: { SERVER_ONLY: true },
      },
      async (ctx) => {
        const jwtPlugin = ctx.context.getPlugin("jwt");
        if (jwtPlugin === null) {
          throw new Error("the insaeng plugin signs with the jwt plugin");
        }
        const issuedAt = Math.floor(Date.now() / 1000);
        const token = await signJWT(ctx, {
          options: jwtPlugin.options,
          header: { typ: "at+jwt" },
          payload: {
            ...ctx.body.claims,
            iat: issuedAt,
            exp: issuedAt + ctx.body.lifetimeSeconds,
            jti: randomUUID(),
          },
        });
        return ctx.json({ token });
      },
    ),
  };

  private async ensureSystemUser(context: AuthContext): Promise<void> {
    const { systemUserId } = this.options;
    if ((await context.internalAdapter.findUserById(systemUserId)) !== null) {
      return;
    }
    const now = new Date();
    await context.adapter.create({
      model: "user",
      data: {
        id: systemUserId,
        email: `${systemUserId}@system.invalid`,
        name: systemUserId,
        emailVerified: false,
        role: systemRole,
        createdAt: now,
        updatedAt: now,
      },
      forceAllowId: true,
    });
  }
}
