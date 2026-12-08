import type { CurrentSessionLookup, Session } from "./session-entity.js";

export interface SessionsRepo {
  findByCookieHeader(
    cookieHeader: string | undefined,
  ): Promise<Session | undefined>;
  findCurrent(cookieHeader: string | undefined): Promise<CurrentSessionLookup>;
}
