export const ADMIN_ROLE = "admin";

export interface Session {
  readonly userId: string;
  readonly email: string;
  readonly name: string;
  readonly isAdmin: boolean;
  readonly isBanned: boolean;
  readonly expiresAt: Date;
}

export interface CurrentSessionUser {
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

export interface CurrentSession {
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
  readonly user: CurrentSessionUser;
}

export interface CurrentSessionLookup {
  readonly current: CurrentSession | null;
  readonly setCookies: readonly string[];
}
