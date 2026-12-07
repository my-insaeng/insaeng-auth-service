import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { Unauthenticated, type Principal } from "@insaeng/auth/domain";
import type { AuthEnv } from "@insaeng/auth/hono";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { BearerAuthenticationMiddleware } from "../../../src/app/http/bearer-authentication-middleware.js";
import { HealthRoute } from "../../../src/app/http/health/health-route.js";
import {
  HonoHttpServer,
  type HttpRoute,
} from "../../../src/app/http/http-server.js";

const principal: Principal = { kind: "user", id: "alice", roles: [] };
const goodToken = "good-token";
const authorized = { headers: { Authorization: `Bearer ${goodToken}` } };
const problemContentType = "application/problem+json";

class WhoAmIRoute implements HttpRoute {
  register(app: OpenAPIHono): void {
    const routes = new OpenAPIHono<AuthEnv>();
    routes.openapi(
      createRoute({
        method: "get",
        path: "/whoami",
        security: [{ insaeng: [] }],
        responses: { 200: { description: "The caller" } },
      }),
      (c) => c.json({ id: c.var.principal.id }, 200),
    );
    app.route("/", routes);
  }
}

function buildApp() {
  return new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new BearerAuthenticationMiddleware({
      execute: (token) =>
        token === goodToken
          ? Promise.resolve(principal)
          : Promise.reject(new Unauthenticated()),
    }),
    publicRoutes: [new HealthRoute(() => true)],
    routes: [new WhoAmIRoute()],
  }).app;
}

describe("BearerAuthenticationMiddleware", () => {
  it("gives a feature route the principal of a verified bearer token", async () => {
    const response = await buildApp().request("/whoami", authorized);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "alice" });
  });

  it("answers a feature route without a bearer token with a 401 problem", async () => {
    const response = await buildApp().request("/whoami");
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe(problemContentType);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
  });

  it("answers a rejected bearer token with a 401 problem", async () => {
    const response = await buildApp().request("/whoami", {
      headers: { Authorization: "Bearer forged" },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
  });

  it("answers unknown routes without a bearer token with a 401 problem", async () => {
    const response = await buildApp().request("/nope");
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });

  it("keeps the probes public", async () => {
    expect((await buildApp().request("/healthz")).status).toBe(200);
  });

  it("describes the bearer security scheme in the OpenAPI document", async () => {
    const response = await buildApp().request("/openapi.json");
    const document = (await response.json()) as {
      components: { securitySchemes: Record<string, unknown> };
    };
    expect(document.components.securitySchemes).toEqual({
      insaeng: expect.objectContaining({
        type: "http",
        scheme: "bearer",
      }) as unknown,
    });
  });
});
