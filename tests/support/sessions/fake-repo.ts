import type {
  Session,
  SessionLookup,
  SessionUser,
} from "../../../src/domain/sessions/session-entity.js";
import type { SessionsRepo } from "../../../src/domain/sessions/sessions-repo.js";

export function aSession(
  userOverrides: Partial<SessionUser> = {},
  expiresAt = new Date("2026-01-08T00:00:00.000Z"),
): Session {
  return {
    expiresAt,
    user: {
      id: "alice",
      email: "alice@example.com",
      name: "Alice",
      roles: [],
      banned: false,
      banExpires: null,
      ...userOverrides,
    },
  };
}

export class FakeSessionsRepo implements SessionsRepo {
  readonly sessionsByCookieHeader = new Map<string, Session>();

  constructor(
    seed: Record<string, Session> = {},
    private readonly setCookies: readonly string[] = [],
  ) {
    for (const [cookieHeader, session] of Object.entries(seed)) {
      this.sessionsByCookieHeader.set(cookieHeader, session);
    }
  }

  findByCookieHeader(cookieHeader: string | undefined): Promise<SessionLookup> {
    const session =
      cookieHeader === undefined
        ? undefined
        : this.sessionsByCookieHeader.get(cookieHeader);
    return Promise.resolve({
      current: session ?? null,
      setCookies: cookieHeader === undefined ? [] : this.setCookies,
    });
  }
}
