import type {
  Session,
  SessionLookup,
} from "../../domain/sessions/session-entity.js";
import type { SessionsRepo } from "../../domain/sessions/sessions-repo.js";
import type {
  BetterAuthSession,
  BetterAuthSignInSource,
} from "../sources/better-auth/better-auth-sign-in-source.js";

export class BetterAuthSessionsRepo implements SessionsRepo {
  constructor(private readonly source: BetterAuthSignInSource) {}

  async findByCookieHeader(
    cookieHeader: string | undefined,
  ): Promise<SessionLookup> {
    if (cookieHeader === undefined || cookieHeader === "") {
      return { current: null, setCookies: [] };
    }
    const { session, setCookies } = await this.source.getSessionWithCookies(
      new Headers({ cookie: cookieHeader }),
    );
    return {
      current: session === null ? null : toSession(session),
      setCookies,
    };
  }
}

function toSession({ session, user }: BetterAuthSession): Session {
  return {
    session: {
      id: session.id,
      userId: session.userId,
      expiresAt: session.expiresAt,
      ipAddress: session.ipAddress ?? null,
      userAgent: session.userAgent ?? null,
      impersonatedBy: session.impersonatedBy ?? null,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    },
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      image: user.image ?? null,
      emailVerified: user.emailVerified,
      role: user.role ?? null,
      banned: user.banned ?? false,
      banReason: user.banReason ?? null,
      banExpires: user.banExpires ?? null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  };
}
