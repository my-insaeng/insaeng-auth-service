export const ADMIN_ROLE = "admin";

export interface SessionUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly roles: readonly string[];
  readonly banned: boolean;
  readonly banExpires: Date | null;
}

export interface Session {
  readonly expiresAt: Date;
  readonly user: SessionUser;
}

export interface SessionLookup {
  readonly current: Session | null;
  readonly setCookies: readonly string[];
}

export function hasAdminRole(user: SessionUser): boolean {
  return user.roles.includes(ADMIN_ROLE);
}

export function isBanActive(
  user: Pick<SessionUser, "banned" | "banExpires">,
  now: Date,
): boolean {
  return user.banned && (user.banExpires === null || user.banExpires > now);
}

export type SessionStanding = "live" | "expired" | "banned";

export function sessionStanding(
  { expiresAt, user }: Session,
  now: Date,
): SessionStanding {
  if (isBanActive(user, now)) {
    return "banned";
  }
  return expiresAt > now ? "live" : "expired";
}
