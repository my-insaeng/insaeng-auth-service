import {
  ADMIN_ROLE,
  type CurrentSession,
  type CurrentSessionLookup,
  type Session,
} from "../../domain/sessions/session-entity.js";
import type { SessionsRepo } from "../../domain/sessions/sessions-repo.js";
import type {
  BetterAuthSession,
  BetterAuthSource,
} from "../sources/better-auth/better-auth-source.js";

type BetterAuthUser = BetterAuthSession["user"];

export class BetterAuthSessionsRepo implements SessionsRepo {
  constructor(
    private readonly source: BetterAuthSource,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async findByCookieHeader(
    cookieHeader: string | undefined,
  ): Promise<Session | undefined> {
    if (cookieHeader === undefined || cookieHeader === "") {
      return undefined;
    }
    const found = await this.source.getSession(
      new Headers({ cookie: cookieHeader }),
    );
    if (found === null) {
      return undefined;
    }
    return {
      userId: found.user.id,
      email: found.user.email,
      name: found.user.name,
      isAdmin: hasAdminRole(found.user.role),
      isBanned: this.isBanned(found.user),
      expiresAt: found.session.expiresAt,
    };
  }

  async findCurrent(
    cookieHeader: string | undefined,
  ): Promise<CurrentSessionLookup> {
    if (cookieHeader === undefined || cookieHeader === "") {
      return { current: null, setCookies: [] };
    }
    const { session, setCookies } = await this.source.getSessionWithCookies(
      new Headers({ cookie: cookieHeader }),
    );
    return {
      current: session === null ? null : toCurrentSession(session),
      setCookies,
    };
  }

  private isBanned(user: BetterAuthUser): boolean {
    if (user.banned !== true) {
      return false;
    }
    return user.banExpires == null || user.banExpires > this.now();
  }
}

function hasAdminRole(role: string | null | undefined): boolean {
  return (role ?? "")
    .split(",")
    .map((name) => name.trim())
    .includes(ADMIN_ROLE);
}

function toCurrentSession({
  session,
  user,
}: BetterAuthSession): CurrentSession {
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
