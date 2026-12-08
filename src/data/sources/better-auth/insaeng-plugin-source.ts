import { validatePublicClientJwks } from "@better-auth/oauth-provider/internal";
import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";
import { z } from "zod";

const systemRole = "insaeng-system";

const clientJwksSchema = z.object({
  keys: z.array(z.record(z.string(), z.unknown())),
});

export type ClientJwks = z.infer<typeof clientJwksSchema>;

export interface InsaengPluginOptions {
  systemUserId: string;
}

export class InsaengPluginSource implements BetterAuthPlugin {
  readonly id = "insaeng";

  constructor(readonly options: InsaengPluginOptions) {}

  readonly endpoints = {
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
