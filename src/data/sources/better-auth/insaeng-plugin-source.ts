import { createHash, randomUUID } from "node:crypto";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { validatePublicClientJwks } from "@better-auth/oauth-provider/internal";
import type { AuthContext, BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
} from "better-auth/api";
import { makeSignature } from "better-auth/crypto";
import { signJWT } from "better-auth/plugins/jwt";
import { z } from "zod";
import { isBanActive } from "../../../domain/sessions/session-entity.js";

const systemRole = "insaeng-system";

const supportedPrompts: readonly unknown[] = ["login", "none"];
const consentRefusedPrompts: readonly unknown[] = ["consent"];

function unsupportedPrompts(prompt: string): string[] {
  return prompt
    .split(" ")
    .filter(
      (value) =>
        value !== "" &&
        !supportedPrompts.includes(value) &&
        !consentRefusedPrompts.includes(value),
    );
}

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

const refreshTokenPaths = new Set(["/oauth2/token", "/oauth2/revoke"]);

const presentedTokenSchema = z.object({
  refresh_token: z.string().optional(),
  token: z.string().optional(),
});

interface StoredRefreshToken {
  id: string;
  clientId: string;
  userId: string;
  authorizationCodeId?: string | null;
  revoked?: Date | null;
  rotationReplayExpiresAt?: Date | null;
}

function storedTokenValue(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

function isReplayOutsideReuseWindow(token: StoredRefreshToken): boolean {
  return (
    token.revoked != null &&
    token.authorizationCodeId != null &&
    (token.rotationReplayExpiresAt == null ||
      token.rotationReplayExpiresAt < new Date())
  );
}

function refreshChainMembers(token: StoredRefreshToken) {
  if (token.authorizationCodeId == null) {
    return [{ field: "id", value: token.id }];
  }
  return [
    { field: "clientId", value: token.clientId },
    { field: "userId", value: token.userId },
    { field: "authorizationCodeId", value: token.authorizationCodeId },
  ];
}

async function endRefreshChain(
  context: AuthContext,
  token: StoredRefreshToken,
): Promise<void> {
  await context.adapter.deleteMany({
    model: "oauthRefreshToken",
    where: refreshChainMembers(token),
  });
}

export interface InsaengPluginOptions {
  systemUserId: string;
  issuer: string;
}

const authorizationQuerySchema = z.object({
  client_id: z.string(),
  redirect_uri: z.string(),
  state: z.string().optional(),
});

const authorizationClientSchema = z.object({
  redirectUris: z.array(z.string()),
  disabled: z.boolean().nullish(),
});

interface OAuthErrorRedirect {
  redirectUri: string;
  error: string;
  description: string;
  state: string | null | undefined;
  issuer: string;
}

function oauthErrorUrl(redirect: OAuthErrorRedirect): URL {
  const url = new URL(redirect.redirectUri);
  url.searchParams.set("error", redirect.error);
  url.searchParams.set("error_description", redirect.description);
  if (redirect.state !== null && redirect.state !== undefined) {
    url.searchParams.set("state", redirect.state);
  }
  url.searchParams.set("iss", redirect.issuer);
  return url;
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
  return oauthErrorUrl({
    redirectUri,
    error: "consent_required",
    description: "consent is not offered; omit prompt=consent",
    state: query.get("state"),
    issuer,
  });
}

const loopbackOrigin =
  /^(http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]))(?::\d*)?(?=[/?]|$)/;

function withoutLoopbackPort(redirectUri: string): string {
  return redirectUri.replace(loopbackOrigin, "$1");
}

function matchesRegisteredRedirect(
  registered: string,
  requested: string,
): boolean {
  return (
    URL.canParse(requested) &&
    withoutLoopbackPort(registered) === withoutLoopbackPort(requested)
  );
}

async function isRegisteredRedirect(
  context: AuthContext,
  clientId: string,
  redirectUri: string,
): Promise<boolean> {
  const client = authorizationClientSchema.safeParse(
    await context.adapter.findOne({
      model: "oauthClient",
      where: [{ field: "clientId", value: clientId }],
    }),
  );
  return (
    client.success &&
    client.data.disabled !== true &&
    client.data.redirectUris.some((registered) =>
      matchesRegisteredRedirect(registered, redirectUri),
    )
  );
}

interface AuthorizationRefusal {
  error: string;
  description: string;
  issuer: string;
}

async function authorizationRefusal(
  ctx: { context: AuthContext; query?: unknown },
  { error, description, issuer }: AuthorizationRefusal,
): Promise<URL> {
  const query = authorizationQuerySchema.safeParse(ctx.query);
  if (
    !query.success ||
    !(await isRegisteredRedirect(
      ctx.context,
      query.data.client_id,
      query.data.redirect_uri,
    ))
  ) {
    throw new APIError("BAD_REQUEST", {
      error,
      error_description: description,
    });
  }
  return oauthErrorUrl({
    redirectUri: query.data.redirect_uri,
    error,
    description,
    state: query.data.state,
    issuer,
  });
}

const bannedUserDescription = "the user is banned";

const banSchema = z.object({
  banned: z.boolean().nullish(),
  banExpires: z.date().nullish(),
});

function isBannedUser(user: unknown): boolean {
  const { banned, banExpires } = banSchema.parse(user);
  return isBanActive(
    { banned: banned ?? false, banExpires: banExpires ?? null },
    new Date(),
  );
}

const authorizationCodeSchema = z.object({ code: z.string() });

const authorizationCodeGrantSchema = z.object({ userId: z.string() });

async function authorizationCodeUser(
  context: AuthContext,
  code: string,
): Promise<unknown> {
  const verification = await context.internalAdapter.findVerificationValue(
    storedTokenValue(code),
  );
  if (verification === null) {
    return null;
  }
  const { userId } = authorizationCodeGrantSchema.parse(
    JSON.parse(verification.value),
  );
  return context.internalAdapter.findUserById(userId);
}

export class InsaengPluginSource implements BetterAuthPlugin {
  static readonly consentRequiredPath = "/insaeng/consent-required";
  static readonly systemRole = systemRole;
  static readonly supportedPrompts = supportedPrompts;
  static readonly unsupportedPrompts = unsupportedPrompts;

  readonly id = "insaeng";

  constructor(readonly options: InsaengPluginOptions) {}

  readonly hooks = {
    before: [
      {
        matcher: (ctx: { path?: string }) => ctx.path === "/oauth2/authorize",
        handler: createAuthMiddleware(async (ctx) => {
          const prompt: unknown = ctx.query?.prompt;
          const refused =
            typeof prompt === "string" ? unsupportedPrompts(prompt) : [];
          if (refused.length === 0) {
            return;
          }
          const refusal = await authorizationRefusal(ctx, {
            error: "invalid_request",
            description: `prompt ${refused.join(" ")} is not supported`,
            issuer: this.options.issuer,
          });
          throw ctx.redirect(refusal.toString());
        }),
      },
      {
        matcher: (ctx: { path?: string }) => ctx.path === "/oauth2/authorize",
        handler: createAuthMiddleware(async (ctx) => {
          const { internalAdapter, authCookies, secret } = ctx.context;
          const sessionToken = await ctx.getSignedCookie(
            authCookies.sessionToken.name,
            secret,
          );
          const current =
            ctx.context.session ??
            (sessionToken
              ? await internalAdapter.findSession(sessionToken)
              : null);
          if (current === null || !isBannedUser(current.user)) {
            return;
          }
          const refusal = await authorizationRefusal(ctx, {
            error: "access_denied",
            description: bannedUserDescription,
            issuer: this.options.issuer,
          });
          throw ctx.redirect(refusal.toString());
        }),
      },
      {
        matcher: (ctx: { path?: string }) => ctx.path === "/oauth2/token",
        handler: createAuthMiddleware(async (ctx) => {
          const presented = authorizationCodeSchema.safeParse(ctx.body);
          if (!presented.success) {
            return;
          }
          const user = await authorizationCodeUser(
            ctx.context,
            presented.data.code,
          );
          if (user !== null && isBannedUser(user)) {
            throw new APIError("BAD_REQUEST", {
              error: "invalid_grant",
              error_description: bannedUserDescription,
            });
          }
        }),
      },
      {
        matcher: (ctx: { path?: string }) =>
          refreshTokenPaths.has(ctx.path ?? ""),
        handler: createAuthMiddleware(async (ctx) => {
          const presented = presentedTokenSchema.safeParse(ctx.body);
          const token = presented.success
            ? (presented.data.refresh_token ?? presented.data.token)
            : undefined;
          if (token === undefined) {
            return;
          }
          const stored = await ctx.context.adapter.findOne<StoredRefreshToken>({
            model: "oauthRefreshToken",
            where: [{ field: "token", value: storedTokenValue(token) }],
          });
          if (stored !== null && isReplayOutsideReuseWindow(stored)) {
            await endRefreshChain(ctx.context, stored);
          }
        }),
      },
    ],
  };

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
    insaengEndRefreshChain: createAuthEndpoint(
      "/insaeng/end-refresh-chain",
      {
        method: "POST",
        body: z.object({ id: z.string() }),
        metadata: { SERVER_ONLY: true },
      },
      async (ctx) => {
        const stored = await ctx.context.adapter.findOne<StoredRefreshToken>({
          model: "oauthRefreshToken",
          where: [{ field: "id", value: ctx.body.id }],
        });
        if (stored !== null) {
          await endRefreshChain(ctx.context, stored);
        }
        return ctx.json({ id: ctx.body.id });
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
