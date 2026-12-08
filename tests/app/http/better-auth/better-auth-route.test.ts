import type { OpenAPIHono } from "@hono/zod-openapi";
import { Unauthenticated } from "@insaeng/auth/domain";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { BetterAuthRoute } from "../../../../src/app/http/better-auth/better-auth-route.js";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";
import type { HandleAuthRequestUseCase } from "../../../../src/domain/auth-endpoints/use-cases/handle-auth-request-use-case.js";

class RejectingAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware(() => {
      throw new Unauthenticated();
    });
  }
}

class StubHandleAuthRequest implements HandleAuthRequestUseCase {
  readonly requests: Request[] = [];

  execute(request: Request): Promise<Response | undefined> {
    this.requests.push(request);
    return Promise.resolve(
      new URL(request.url).pathname.endsWith("/blocked")
        ? undefined
        : Response.json({ ok: true }),
    );
  }
}

function buildApp(): { app: OpenAPIHono; useCase: StubHandleAuthRequest } {
  const useCase = new StubHandleAuthRequest();
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [new BetterAuthRoute(useCase)],
  });
  return { app: server.app, useCase };
}

describe("BetterAuthRoute", () => {
  it("answers /api/auth requests from the use case without credentials", async () => {
    const { app } = buildApp();

    const response = await app.request("/api/auth/ok");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("passes the raw request through", async () => {
    const { app, useCase } = buildApp();
    const body = JSON.stringify({ provider: "google" });

    await app.request("http://auth.test/api/auth/sign-in/social?x=1", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: "a=b" },
      body,
    });

    const [request] = useCase.requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("http://auth.test/api/auth/sign-in/social?x=1");
    expect(request?.headers.get("cookie")).toBe("a=b");
    expect(await request?.text()).toBe(body);
  });

  it("answers a blocked request with the server's 404 problem", async () => {
    const { app } = buildApp();

    const response = await app.request("/api/auth/blocked");

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json",
    );
    expect(await response.json()).toEqual({
      type: "about:blank",
      title: "Not Found",
      status: 404,
      detail: "No route for GET /api/auth/blocked",
      instance: "/api/auth/blocked",
    });
  });

  it("leaves paths outside /api/auth to the rest of the server", async () => {
    const { app, useCase } = buildApp();

    const response = await app.request("/api/authx/ok");

    expect(response.status).toBe(401);
    expect(useCase.requests).toHaveLength(0);
  });
});
