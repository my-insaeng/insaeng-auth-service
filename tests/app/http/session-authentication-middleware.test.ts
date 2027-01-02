import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { AuthEnv } from "@insaeng/auth/hono";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { HealthRoute } from "../../../src/app/http/health/health-route.js";
import {
  HonoHttpServer,
  type HttpRoute,
} from "../../../src/app/http/http-server.js";
import { SessionAuthenticationMiddleware } from "../../../src/app/http/session-authentication-middleware.js";
import { ResolveSessionCallerUseCaseImpl } from "../../../src/domain/sessions/use-cases/resolve-session-caller-use-case.js";
import {
  FakeSessionsRepo,
  aSession,
} from "../../support/sessions/fake-repo.js";

const aliceCookie = "__Secure-better-auth.session_token=alice";
const adminCookie = "__Secure-better-auth.session_token=admin";
const bannedCookie = "__Secure-better-auth.session_token=banned";
const sessionCookies = [
  "__Secure-better-auth.session_token=renewed; Max-Age=604800",
  "__Secure-better-auth.session_data=; Max-Age=0",
];
const now = new Date("2026-01-01T00:00:00.000Z");
const problemContentType = "application/problem+json";

class FailingRoute implements HttpRoute {
  register(app: OpenAPIHono): void {
    app.openapi(
      createRoute({
        method: "get",
        path: "/fails",
        security: [{ insaeng: ["devices:list"] }],
        responses: { 200: { description: "Never" } },
      }),
      () => {
        throw new Error("route failed");
      },
    );
  }
}

class WhoAmIRoute implements HttpRoute {
  constructor(private readonly security: { insaeng: string[] }[]) {}

  register(app: OpenAPIHono): void {
    const routes = new OpenAPIHono<AuthEnv>();
    routes.openapi(
      createRoute({
        method: "get",
        path: "/whoami",
        security: this.security,
        responses: { 200: { description: "The caller" } },
      }),
      (c) => c.json(c.var.principal, 200),
    );
    app.route("/", routes);
  }
}

function buildApp(security = [{ insaeng: ["devices:list"] }]) {
  const repo = new FakeSessionsRepo(
    {
      [aliceCookie]: aSession(),
      [adminCookie]: aSession({ id: "root", roles: ["admin"] }),
      [bannedCookie]: aSession({ id: "mallory", banned: true }),
    },
    sessionCookies,
  );
  return new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new SessionAuthenticationMiddleware(
      new ResolveSessionCallerUseCaseImpl(repo, () => now),
      "configured-session-cookie",
    ),
    publicRoutes: [new HealthRoute(() => true)],
    routes: [new WhoAmIRoute(security), new FailingRoute()],
  }).app;
}

function withCookie(cookie: string) {
  return { headers: { Cookie: cookie } };
}

describe("SessionAuthenticationMiddleware", () => {
  it("gives a feature route the caller behind the session cookie", async () => {
    const response = await buildApp().request(
      "/whoami",
      withCookie(aliceCookie),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      kind: "user",
      id: "alice",
      roles: [],
      email: "alice@example.com",
      name: "Alice",
    });
  });

  it("gives an admin's caller the admin role", async () => {
    const response = await buildApp().request(
      "/whoami",
      withCookie(adminCookie),
    );
    expect(await response.json()).toMatchObject({
      id: "root",
      roles: ["admin"],
    });
  });

  it("answers a feature route without a cookie with a 401 problem", async () => {
    const response = await buildApp().request("/whoami");
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });

  it("answers an unknown session with a 401 problem", async () => {
    const response = await buildApp().request(
      "/whoami",
      withCookie("__Secure-better-auth.session_token=forged"),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });

  it("answers a banned user's session with a 401 problem", async () => {
    const response = await buildApp().request(
      "/whoami",
      withCookie(bannedCookie),
    );
    expect(response.status).toBe(401);
  });

  it.each([
    ["a live session", "/whoami", aliceCookie, 200],
    ["a dead session", "/whoami", "session=dead", 401],
    ["a route that fails", "/fails", aliceCookie, 500],
  ])(
    "returns every session cookie for %s",
    async (_case, path, cookie, status) => {
      const response = await buildApp().request(path, withCookie(cookie));

      expect(response.status).toBe(status);
      expect(response.headers.getSetCookie()).toEqual(sessionCookies);
    },
  );

  it("keeps the probes public", async () => {
    expect((await buildApp().request("/healthz")).status).toBe(200);
  });

  it("refuses a feature route that declares no permission", () => {
    expect(() => buildApp([])).toThrow(
      "Every feature route must declare its permission; missing on GET /whoami",
    );
  });

  it("describes the configured session cookie in the OpenAPI document", async () => {
    const response = await buildApp().request("/openapi.json");
    const document = (await response.json()) as {
      components: { securitySchemes: Record<string, unknown> };
    };
    expect(document.components.securitySchemes).toEqual({
      insaeng: expect.objectContaining({
        type: "apiKey",
        in: "cookie",
        name: "configured-session-cookie",
      }) as unknown,
    });
  });
});
