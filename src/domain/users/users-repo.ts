import type { User, UserRole } from "./user-entity.js";

export interface UsersRepo {
  findByEmail(email: string): Promise<User | undefined>;
  findById(id: string): Promise<User | undefined>;
  list(): Promise<User[]>;
  setRole(id: string, role: UserRole): Promise<void>;
  setBanned(id: string, banned: boolean): Promise<void>;
  created(signal: AbortSignal): AsyncIterable<User>;
}
