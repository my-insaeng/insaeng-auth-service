import type {
  Session,
  SessionLookup,
} from "../../domain/sessions/session-entity.js";
import type { SessionsRepo } from "../../domain/sessions/sessions-repo.js";
import { PostgresBetterAuthInstanceSource } from "../sources/better-auth/better-auth-instance-source.js";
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
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      roles: PostgresBetterAuthInstanceSource.parseRoles(user.role),
      banned: user.banned ?? false,
      banExpires: user.banExpires ?? null,
    },
  };
}
