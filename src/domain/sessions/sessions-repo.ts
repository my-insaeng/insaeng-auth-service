import type { Session } from "./session-entity.js";

export interface SessionsRepo {
  findByCookieHeader(
    cookieHeader: string | undefined,
  ): Promise<Session | undefined>;
}
