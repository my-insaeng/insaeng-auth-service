import type { SessionLookup } from "./session-entity.js";

export interface SessionsRepo {
  findByCookieHeader(cookieHeader: string | undefined): Promise<SessionLookup>;
}
