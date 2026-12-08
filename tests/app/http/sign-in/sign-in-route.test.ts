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
import { SignInRoute } from "../../../../src/app/http/sign-in/sign-in-route.js";
import type { SignInRedirect } from "../../../../src/domain/sign-in/sign-in-entity.js";
import { CompleteSignInUseCaseImpl } from "../../../../src/domain/sign-in/use-cases/complete-sign-in-use-case.js";
import { SignOutUseCaseImpl } from "../../../../src/domain/sign-in/use-cases/sign-out-use-case.js";
import type {
  StartSignInInput,
  StartSignInUseCase,
} from "../../../../src/domain/sign-in/use-cases/start-sign-in-use-case.js";
import {
  completedRedirect,
  RecordingSignInRepo,
  signedOut,
} from "../../../support/sign-in/fake-repo.js";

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

function buildApp() {
  const startSignIn = new RecordingStartSignIn();
  const repo = new RecordingSignInRepo();
  const route = new SignInRoute(
    startSignIn,
    new CompleteSignInUseCaseImpl(repo),
    new SignOutUseCaseImpl(repo),
  );
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [route],
  });
  return { app: server.app, startSignIn, repo };
}

function postSignIn(app: OpenAPIHono, body: unknown) {
  return app.request("/api/auth/sign-in/social", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("SignInRoute", () => {
  it("answers with the provider URL and sets every sign-in cookie without credentials", async () => {
    const { app, startSignIn } = buildApp();

    const response = await postSignIn(app, {
      provider: "google",
      callbackURL: "https://notes.apps.example.test/",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: googleUrl, redirect: true });
    expect(response.headers.getSetCookie()).toEqual([stateCookie, nonceCookie]);
    expect(startSignIn.inputs).toEqual([
      { provider: "google", redirect: "https://notes.apps.example.test/" },
    ]);
  });

  it("starts sign-in without a callback URL", async () => {
    const { app, startSignIn } = buildApp();

    const response = await postSignIn(app, { provider: "google" });

    expect(response.status).toBe(200);
    expect(startSignIn.inputs).toEqual([
      { provider: "google", redirect: undefined },
    ]);
  });

  it("answers an unknown provider with a 400 problem", async () => {
    const { app, startSignIn } = buildApp();

    const response = await postSignIn(app, { provider: "github" });

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json",
    );
    expect(startSignIn.inputs).toHaveLength(0);
  });

  it("completes the Google callback with the request's cookies and redirects with every cookie set", async () => {
    const { app, repo } = buildApp();
    const cookie = "__Secure-better-auth.state=abc.sig; other=1";

    const response = await app.request(
      "/api/auth/callback/google?code=code-1&state=abc&scope=email",
      { headers: { Cookie: cookie } },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(completedRedirect.location);
    expect(response.headers.getSetCookie()).toEqual(
      completedRedirect.setCookies,
    );
    expect(repo.completions).toEqual([
      { provider: "google", cookie, query: { code: "code-1", state: "abc" } },
    ]);
  });

  it("signs out the browser session and expires its cookies without credentials", async () => {
    const { app, repo } = buildApp();
    const cookie = "__Secure-better-auth.session_token=xyz.sig";

    const response = await app.request("/api/auth/sign-out", {
      method: "POST",
      headers: { Cookie: cookie },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(response.headers.getSetCookie()).toEqual(signedOut.setCookies);
    expect(repo.signOuts).toEqual([cookie]);
  });

  it.each([
    ["GET", "/api/auth/admin/list-users"],
    ["POST", "/api/auth/update-user"],
    ["GET", "/api/auth/ok"],
  ])(
    "leaves %s %s unmounted, so it needs credentials",
    async (method, path) => {
      const { app } = buildApp();

      const response = await app.request(path, { method });

      expect(response.status).toBe(401);
    },
  );
});
