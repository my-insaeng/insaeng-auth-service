import { Unauthenticated } from "@insaeng/auth/domain";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";
import { SessionRoute } from "../../../../src/app/http/sessions/session-route.js";
import type { SessionLookup } from "../../../../src/domain/sessions/session-entity.js";
import type { GetCurrentSessionUseCase } from "../../../../src/domain/sessions/use-cases/get-current-session-use-case.js";
import { aSession } from "../../../support/sessions/fake-repo.js";

const cookieHeader = "__Secure-better-auth.session_token=abc";
const refreshedCookie =
  "__Secure-better-auth.session_token=abc; Max-Age=604800; Path=/; HttpOnly; Secure";

class RejectingAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware(() => {
      throw new Unauthenticated();
    });
  }
}

class RecordingGetCurrentSession implements GetCurrentSessionUseCase {
  readonly cookieHeaders: (string | undefined)[] = [];

  constructor(private readonly lookup: SessionLookup) {}

  execute(cookieHeader: string | undefined): Promise<SessionLookup> {
    this.cookieHeaders.push(cookieHeader);
    return Promise.resolve(this.lookup);
  }
}

function buildApp(lookup: SessionLookup) {
  const getCurrentSession = new RecordingGetCurrentSession(lookup);
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [new SessionRoute(getCurrentSession)],
  });
  return { app: server.app, getCurrentSession };
}

describe("SessionRoute", () => {
  it("answers with better-auth's session shape and the refreshed cookie without credentials", async () => {
    const { app, getCurrentSession } = buildApp({
      current: aSession(),
      setCookies: [refreshedCookie],
    });

    const response = await app.request("/api/auth/get-session", {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      session: {
        id: "session-1",
        userId: "alice",
        expiresAt: "2026-01-08T00:00:00.000Z",
        ipAddress: null,
        userAgent: null,
        impersonatedBy: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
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
        createdAt: "2025-12-01T00:00:00.000Z",
        updatedAt: "2025-12-01T00:00:00.000Z",
      },
    });
    expect(response.headers.getSetCookie()).toEqual([refreshedCookie]);
    expect(getCurrentSession.cookieHeaders).toEqual([cookieHeader]);
  });

  it("answers null without a session", async () => {
    const { app, getCurrentSession } = buildApp({
      current: null,
      setCookies: [],
    });

    const response = await app.request("/api/auth/get-session");

    expect(response.status).toBe(200);
    expect(await response.json()).toBeNull();
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(getCurrentSession.cookieHeaders).toEqual([undefined]);
  });
});
