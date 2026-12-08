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
    session: {
      id: "session-1",
      userId: "alice",
      expiresAt,
      ipAddress: null,
      userAgent: null,
      impersonatedBy: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    user: {
      id: "alice",
      email: "alice@example.com",
      name: "Alice",
      image: null,
      emailVerified: true,
      role: null,
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: new Date("2025-12-01T00:00:00.000Z"),
      updatedAt: new Date("2025-12-01T00:00:00.000Z"),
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
      setCookies: session === undefined ? [] : this.setCookies,
    });
  }
}
