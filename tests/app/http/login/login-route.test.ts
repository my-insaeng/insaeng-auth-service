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
import { LoginRoute } from "../../../../src/app/http/login/login-route.js";
import type { SignInRedirect } from "../../../../src/domain/sign-in/sign-in-entity.js";
import type {
  StartSignInInput,
  StartSignInUseCase,
} from "../../../../src/domain/sign-in/use-cases/start-sign-in-use-case.js";

const googleUrl = "https://accounts.google.com/o/oauth2/v2/auth?state=abc";
const stateCookie = "__Secure-better-auth.state=abc; Path=/; HttpOnly; Secure";
const nonceCookie = "__Secure-better-auth.nonce=xyz; Path=/; HttpOnly; Secure";

class RejectingAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware(() => {
      throw new Unauthenticated();
    });
  }
}

class RecordingStartSignIn implements StartSignInUseCase {
  readonly inputs: StartSignInInput[] = [];

  execute(input: StartSignInInput): Promise<SignInRedirect> {
    this.inputs.push(input);
    return Promise.resolve({
      location: googleUrl,
      setCookies: [stateCookie, nonceCookie],
    });
  }
}

function buildApp(): { app: OpenAPIHono; startSignIn: RecordingStartSignIn } {
  const startSignIn = new RecordingStartSignIn();
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [new LoginRoute(startSignIn)],
  });
  return { app: server.app, startSignIn };
}

describe("LoginRoute", () => {
  it("redirects to Google and sets every sign-in cookie without credentials", async () => {
    const { app } = buildApp();

    const response = await app.request(
      "/login?redirect=https%3A%2F%2Fnotes.apps.example.test%2F",
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(googleUrl);
    expect(response.headers.getSetCookie()).toEqual([stateCookie, nonceCookie]);
  });

  it("starts Google sign-in with the requested redirect", async () => {
    const { app, startSignIn } = buildApp();

    await app.request(
      "/login?redirect=https%3A%2F%2Fnotes.apps.example.test%2Fpage",
    );

    expect(startSignIn.inputs).toEqual([
      { provider: "google", redirect: "https://notes.apps.example.test/page" },
    ]);
  });

  it("starts Google sign-in without a redirect", async () => {
    const { app, startSignIn } = buildApp();

    const response = await app.request("/login");

    expect(response.status).toBe(302);
    expect(startSignIn.inputs).toEqual([
      { provider: "google", redirect: undefined },
    ]);
  });

  it("ignores the OAuth provider's signed authorization query", async () => {
    const { app, startSignIn } = buildApp();

    const response = await app.request(
      "/login?client_id=notes&response_type=code&exp=1&iat=1&sig=abc",
    );

    expect(response.status).toBe(302);
    expect(startSignIn.inputs).toEqual([
      { provider: "google", redirect: undefined },
    ]);
  });
});
