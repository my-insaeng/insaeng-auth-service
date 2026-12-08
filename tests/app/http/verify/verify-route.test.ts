import type { OpenAPIHono } from "@hono/zod-openapi";
import { Unauthenticated } from "@insaeng/auth/domain";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";
import { VerifyRoute } from "../../../../src/app/http/verify/verify-route.js";
import type { RequestDecision } from "../../../../src/domain/authz-decisions/request-decision-entity.js";
import type {
  VerifyRequestInput,
  VerifyRequestUseCase,
} from "../../../../src/domain/authz-decisions/use-cases/verify-request-use-case.js";

const loginLocation =
  "https://auth.apps.example.test/login?redirect=https%3A%2F%2Fnotes.apps.example.test%2F";

class RejectingAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware(() => {
      throw new Unauthenticated();
    });
  }
}

class StubVerifyRequest implements VerifyRequestUseCase {
  readonly inputs: VerifyRequestInput[] = [];

  constructor(private readonly decision: RequestDecision) {}

  execute(input: VerifyRequestInput): Promise<RequestDecision> {
    this.inputs.push(input);
    return Promise.resolve(this.decision);
  }
}

function buildApp(decision: RequestDecision): {
  app: OpenAPIHono;
  verifyRequest: StubVerifyRequest;
} {
  const verifyRequest = new StubVerifyRequest(decision);
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [new VerifyRoute(verifyRequest)],
  });
  return { app: server.app, verifyRequest };
}

describe("VerifyRoute", () => {
  it("builds the verify input from Traefik's forwarded headers", async () => {
    const { app, verifyRequest } = buildApp({
      outcome: "pass",
      authorization: "Bearer minted",
    });

    await app.request("/verify", {
      headers: {
        "X-Forwarded-Host": "notes.apps.example.test",
        "X-Forwarded-Method": "POST",
        "X-Forwarded-Proto": "https",
        "X-Forwarded-Uri": "/notes?page=2",
        Accept: "text/html",
        Authorization: "Bearer client",
        Cookie: "session=abc",
        Origin: "https://notes.apps.example.test",
        "Sec-Fetch-Site": "same-origin",
      },
    });

    expect(verifyRequest.inputs).toEqual([
      {
        host: "notes.apps.example.test",
        method: "POST",
        originalUrl: "https://notes.apps.example.test/notes?page=2",
        acceptHeader: "text/html",
        authorizationHeader: "Bearer client",
        cookieHeader: "session=abc",
        originHeader: "https://notes.apps.example.test",
        secFetchSiteHeader: "same-origin",
      },
    ]);
  });

  it("describes the forwarded headers in the OpenAPI document", async () => {
    const { app } = buildApp({
      outcome: "pass",
      authorization: "Bearer minted",
    });

    const response = await app.request("/openapi.json");

    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: {
        "/verify": { get: { parameters: { name: string; in: string }[] } };
      };
    };
    expect(
      document.paths["/verify"].get.parameters.map(
        ({ name, in: location }) => ({
          name,
          in: location,
        }),
      ),
    ).toEqual(
      [
        "x-forwarded-host",
        "x-forwarded-method",
        "x-forwarded-proto",
        "x-forwarded-uri",
        "accept",
        "authorization",
        "cookie",
        "origin",
        "sec-fetch-site",
      ].map((name) => ({ name, in: "header" })),
    );
  });

  it("leaves the original URL out without a forwarded scheme and host", async () => {
    const { app, verifyRequest } = buildApp({
      outcome: "pass",
      authorization: "Bearer minted",
    });

    await app.request("/verify", { headers: { "X-Forwarded-Uri": "/notes" } });

    expect(verifyRequest.inputs[0]?.originalUrl).toBeUndefined();
  });

  it("passes with the Authorization header for Traefik to copy upstream", async () => {
    const { app } = buildApp({
      outcome: "pass",
      authorization: "Bearer minted",
    });

    const response = await app.request("/verify");

    expect(response.status).toBe(200);
    expect(response.headers.get("authorization")).toBe("Bearer minted");
  });

  it("redirects to sign in", async () => {
    const { app } = buildApp({ outcome: "redirect", location: loginLocation });

    const response = await app.request("/verify");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(loginLocation);
  });

  it.each([
    [401, "no_credentials"],
    [403, "no_role"],
    [403, "cross_site_request"],
  ] as const)(
    "denies with %i and a problem body for %s",
    async (status, reason) => {
      const { app } = buildApp({ outcome: "deny", status, reason });

      const response = await app.request("/verify");

      expect(response.status).toBe(status);
      expect(response.headers.get("content-type")).toBe(
        "application/problem+json",
      );
      expect(response.headers.get("authorization")).toBeNull();
      expect(await response.json()).toMatchObject({
        status,
        instance: "/verify",
      });
    },
  );
});
