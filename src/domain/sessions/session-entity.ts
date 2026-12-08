export const ADMIN_ROLE = "admin";

export interface Session {
  readonly userId: string;
  readonly email: string;
  readonly name: string;
  readonly isAdmin: boolean;
  readonly isBanned: boolean;
  readonly expiresAt: Date;
}
