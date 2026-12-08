import type { Session } from "../../../src/domain/sessions/session-entity.js";
import type { SessionsRepo } from "../../../src/domain/sessions/sessions-repo.js";

export function aSession(overrides: Partial<Session> = {}): Session {
  return {
    userId: "alice",
    email: "alice@example.com",
    name: "Alice",
    isAdmin: false,
    isBanned: false,
    expiresAt: new Date("2026-01-08T00:00:00.000Z"),
    ...overrides,
  };
}

export class FakeSessionsRepo implements SessionsRepo {
  readonly sessionsByCookieHeader = new Map<string, Session>();

  constructor(seed: Record<string, Session> = {}) {
    for (const [cookieHeader, session] of Object.entries(seed)) {
      this.sessionsByCookieHeader.set(cookieHeader, session);
    }
  }

  findByCookieHeader(
    cookieHeader: string | undefined,
  ): Promise<Session | undefined> {
    return Promise.resolve(
      cookieHeader === undefined
        ? undefined
        : this.sessionsByCookieHeader.get(cookieHeader),
    );
  }
}
