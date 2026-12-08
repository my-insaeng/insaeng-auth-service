import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { makeSignature } from "better-auth/crypto";

const systemRole = "insaeng-system";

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
