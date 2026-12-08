import type {
  User,
  UserCreated,
  UserRole,
} from "../../../src/domain/users/user-entity.js";
import type { UsersRepo } from "../../../src/domain/users/users-repo.js";

export function aUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    email: "alice@example.com",
    emailVerified: true,
    name: "Alice",
    role: "user",
    banned: false,
    ...overrides,
  };
}

export class FakeUsersRepo implements UsersRepo {
  readonly users = new Map<string, User>();
  readonly setRoleCalls: { id: string; role: UserRole }[] = [];
  readonly created: UserCreated[] = [];
  readonly processedEventIds = new Set<string>();

  constructor(...seed: User[]) {
    for (const user of seed) {
      this.users.set(user.id, user);
    }
  }

  findByEmail(email: string): Promise<User | undefined> {
    return Promise.resolve(
      [...this.users.values()].find((user) => user.email === email),
    );
  }

  findById(id: string): Promise<User | undefined> {
    return Promise.resolve(this.users.get(id));
  }

  list(): Promise<User[]> {
    return Promise.resolve([...this.users.values()]);
  }

  setRole(id: string, role: UserRole): Promise<void> {
    this.setRoleCalls.push({ id, role });
    return this.update(id, { role });
  }

  setBanned(id: string, banned: boolean): Promise<void> {
    return this.update(id, { banned });
  }

  listUnprocessedCreated(): Promise<UserCreated[]> {
    return Promise.resolve(
      this.created.filter((event) => !this.processedEventIds.has(event.id)),
    );
  }

  markCreatedProcessed(eventId: string): Promise<void> {
    this.processedEventIds.add(eventId);
    return Promise.resolve();
  }

  private update(id: string, changes: Partial<User>): Promise<void> {
    const user = this.users.get(id);
    if (user === undefined) {
      return Promise.reject(new Error(`Unknown user id ${id}`));
    }
    this.users.set(id, { ...user, ...changes });
    return Promise.resolve();
  }
}
