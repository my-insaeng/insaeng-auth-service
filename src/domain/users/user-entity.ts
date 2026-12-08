export type UserRole = "user" | "admin";

export interface User {
  readonly id: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly name: string;
  readonly role: UserRole;
  readonly banned: boolean;
}

export interface UserCreated {
  readonly id: string;
  readonly userId: string;
  readonly email: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class NotFound extends Error {
  override readonly name = "NotFound";

  constructor(readonly userId: string) {
    super(`User ${userId} not found`);
  }
}

export class CannotBanSelf extends Error {
  override readonly name = "CannotBanSelf";

  constructor(readonly userId: string) {
    super(`User ${userId} cannot ban themselves`);
  }
}
