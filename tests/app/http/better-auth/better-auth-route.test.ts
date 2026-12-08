import type { OpenAPIHono } from "@hono/zod-openapi";
import { Unauthenticated } from "@insaeng/auth/domain";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import {
  type AuthHandler,
  BetterAuthRoute,
} from "../../../../src/app/http/better-auth/better-auth-route.js";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";

class RejectingAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware(() => {
      throw new Unauthenticated();
    });
  }
}

function buildApp(): { app: OpenAPIHono; requests: Request[] } {
  const requests: Request[] = [];
  const handler: AuthHandler = (request) => {
    requests.push(request);
    return Promise.resolve(Response.json({ ok: true }, { status: 200 }));
  };
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [new BetterAuthRoute(handler)],
  });
  return { app: server.app, requests };
}

describe("BetterAuthRoute", () => {
  it("hands better-auth requests to the handler without credentials", async () => {
    const { app, requests } = buildApp();

    const response = await app.request("/api/auth/ok");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(requests).toHaveLength(1);
  });

  it("passes the raw request through", async () => {
    const { app, requests } = buildApp();
    const body = JSON.stringify({ provider: "google" });

    await app.request("http://auth.test/api/auth/sign-in/social?x=1", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: "a=b" },
      body,
    });

    const [request] = requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("http://auth.test/api/auth/sign-in/social?x=1");
    expect(request?.headers.get("cookie")).toBe("a=b");
    expect(await request?.text()).toBe(body);
  });

  it.each([
    ["GET", "/api/auth/admin/list-users"],
    ["POST", "/api/auth/admin/ban-user"],
    ["POST", "/api/auth/admin/set-role"],
    ["GET", "/api/auth/admin/list-users/"],
    ["GET", "/api/auth/admin"],
    ["GET", "/api/auth/admin/"],
    ["GET", "/api/auth/%61dmin/list-users"],
    ["GET", "/api/auth/admin%2Flist-users"],
    ["GET", "/api/auth/%2561dmin/list-users"],
    ["GET", "/api/auth//admin/list-users"],
    ["GET", "/api/auth/Admin/List-Users"],
  ])(
    "answers %s %s with a 404 problem and never calls the handler",
    async (method, path) => {
      const { app, requests } = buildApp();

      const response = await app.request(path, { method });

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toBe(
        "application/problem+json",
      );
      expect(await response.json()).toMatchObject({
        title: "Not Found",
        status: 404,
      });
      expect(requests).toHaveLength(0);
    },
  );

  it("leaves paths outside /api/auth to the rest of the server", async () => {
    const { app, requests } = buildApp();

    const response = await app.request("/api/authx/ok");

    expect(response.status).toBe(401);
    expect(requests).toHaveLength(0);
  });
});
