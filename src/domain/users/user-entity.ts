export type UserRole = "user" | "admin";

export interface User {
  readonly id: string;
  readonly email: string;
  readonly emailVerified: boolean;
  readonly name: string;
  readonly role: UserRole;
  readonly banned: boolean;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
