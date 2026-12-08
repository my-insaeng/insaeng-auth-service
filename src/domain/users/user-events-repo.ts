import type { UserCreated } from "./user-entity.js";

export interface UserEventsRepo {
  listUnprocessedCreated(): Promise<UserCreated[]>;
  markProcessed(eventId: string): Promise<void>;
}
