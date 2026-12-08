export const ADMIN_ROLE = "admin";

export interface SessionUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly image: string | null;
  readonly emailVerified: boolean;
  readonly role: string | null;
  readonly banned: boolean;
  readonly banReason: string | null;
  readonly banExpires: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface Session {
  readonly session: {
    readonly id: string;
    readonly userId: string;
    readonly expiresAt: Date;
    readonly ipAddress: string | null;
    readonly userAgent: string | null;
    readonly impersonatedBy: string | null;
    readonly createdAt: Date;
    readonly updatedAt: Date;
  };
  readonly user: SessionUser;
}

export interface SessionLookup {
  readonly current: Session | null;
  readonly setCookies: readonly string[];
}

export function hasAdminRole(user: SessionUser): boolean {
  return (user.role ?? "")
    .split(",")
    .map((name) => name.trim())
    .includes(ADMIN_ROLE);
}

export function isBanActive(
  user: Pick<SessionUser, "banned" | "banExpires">,
  now: Date,
): boolean {
  return user.banned && (user.banExpires === null || user.banExpires > now);
}

export type SessionStanding = "live" | "expired" | "banned";

export function sessionStanding(
  { session, user }: Session,
  now: Date,
): SessionStanding {
  if (isBanActive(user, now)) {
    return "banned";
  }
  return session.expiresAt > now ? "live" : "expired";
}
