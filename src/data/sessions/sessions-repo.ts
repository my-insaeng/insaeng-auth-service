import {
  ADMIN_ROLE,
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
