import type { User, UserCreated, UserRole } from "./user-entity.js";

export interface UsersRepo {
  findByEmail(email: string): Promise<User | undefined>;
  findById(id: string): Promise<User | undefined>;
  list(): Promise<User[]>;
  setRole(id: string, role: UserRole): Promise<void>;
  setBanned(id: string, banned: boolean): Promise<void>;
  listUnprocessedCreated(): Promise<UserCreated[]>;
  markCreatedProcessed(eventId: string): Promise<void>;
}
