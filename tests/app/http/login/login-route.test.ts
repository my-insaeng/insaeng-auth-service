import type { OpenAPIHono } from "@hono/zod-openapi";
import { Unauthenticated } from "@insaeng/auth/domain";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { decodeJwt, decodeProtectedHeader } from "jose";
import { pino } from "pino";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthEndpointsRoute } from "../../../../src/app/http/auth-endpoints/auth-endpoints-route.js";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";
import { LoginRoute } from "../../../../src/app/http/login/login-route.js";
import { BetterAuthEndpointsRepo } from "../../../../src/data/auth-endpoints/auth-endpoints-repo.js";
import { BetterAuthSignInRepo } from "../../../../src/data/sign-in/sign-in-repo.js";
import { ForwardAuthEndpointUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import { ListAuthEndpointsUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/list-auth-endpoints-use-case.js";
import type { SignInRedirect } from "../../../../src/domain/sign-in/sign-in-entity.js";
import {
  type StartSignInInput,
  type StartSignInUseCase,
  StartSignInUseCaseImpl,
} from "../../../../src/domain/sign-in/use-cases/start-sign-in-use-case.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuthSource,
  pkceAuthorization,
} from "../../../support/better-auth-flow.js";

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

  it("starts Google sign-in with the provider's signed authorization query, less the redirect", async () => {
    const { app, startSignIn } = buildApp();

    const response = await app.request(
      "/login?client_id=notes&redirect=https%3A%2F%2Fnotes.apps.example.test%2F&ba_param=client_id&ba_param=exp&exp=1&sig=a%2Bb%3D",
    );

    expect(response.status).toBe(302);
    expect(startSignIn.inputs).toEqual([
      {
        provider: "google",
        redirect: "https://notes.apps.example.test/",
        oauthQuery:
          "client_id=notes&ba_param=client_id&ba_param=exp&exp=1&sig=a%2Bb%3D",
      },
    ]);
  });

  it("starts Google sign-in without an authorization query when the query is unsigned", async () => {
    const { app, startSignIn } = buildApp();

    await app.request("/login?client_id=notes&response_type=code");

    expect(startSignIn.inputs).toEqual([
      { provider: "google", redirect: undefined, oauthQuery: undefined },
    ]);
  });
});

describe("LoginRoute with better-auth", () => {
  const cli = {
    clientId: "insaeng-cli",
    redirectUri: "http://127.0.0.1:8765/callback",
    resource: "https://notes.apps.example.test",
  };
  let flow: BetterAuthFlow;
  let app: OpenAPIHono;

  beforeAll(async () => {
    const source = await migratedBetterAuthSource();
    flow = new BetterAuthFlow(source);
    await flow.registerPublicClient(cli, "insaeng CLI");
    app = new HonoHttpServer({
      logger: pino({ level: "silent" }),
      authentication: new RejectingAuthentication(),
      publicRoutes: [
        new LoginRoute(
          new StartSignInUseCaseImpl(new BetterAuthSignInRepo(source), {
            parentDomain: "apps.example.test",
            fallback: `${flowBaseUrl}/`,
          }),
        ),
        new AuthEndpointsRoute(
          new ListAuthEndpointsUseCaseImpl(new BetterAuthEndpointsRepo(source)),
          new ForwardAuthEndpointUseCaseImpl(
            new BetterAuthEndpointsRepo(source),
          ),
        ),
      ],
    }).app;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function signedLoginUrl(): Promise<URL> {
    const authorize = await app.request(
      `${flowBaseUrl}/api/auth/oauth2/authorize?${pkceAuthorization(cli).query.toString()}`,
    );
    return new URL(authorize.headers.get("location") ?? "", flowBaseUrl);
  }

  it("refuses a tampered signed authorization query with a problem", async () => {
    const loginUrl = await signedLoginUrl();
    loginUrl.searchParams.set("scope", "openid offline_access email");

    const response = await app.request(loginUrl.toString());

    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json",
    );
    await expect(response.json()).resolves.toMatchObject({
      status: 400,
      detail: "The OAuth authorization request is invalid or has expired",
    });
  });

  it("refuses an expired signed authorization query with a problem", async () => {
    const loginUrl = await signedLoginUrl();
    const exp = Number(loginUrl.searchParams.get("exp"));
    vi.useFakeTimers({ toFake: ["Date"], now: (exp + 1) * 1000 });

    const response = await app.request(loginUrl.toString());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      status: 400,
      detail: "The OAuth authorization request is invalid or has expired",
    });
  });

  it("resumes the OAuth authorization after Google sign-in, so the client exchanges its code for an at+jwt", async () => {
    const authorization = pkceAuthorization(cli);

    const authorize = await app.request(
      `${flowBaseUrl}/api/auth/oauth2/authorize?${authorization.query.toString()}`,
    );
    const loginUrl = new URL(
      authorize.headers.get("location") ?? "",
      flowBaseUrl,
    );
    const login = await app.request(loginUrl.toString());
    const callback = await flow.completeGoogleSignIn(
      login.headers.get("location") ?? "",
      login.headers.getSetCookie(),
      (request) => app.request(request),
    );
    const resumed = new URL(callback.headers.get("location") ?? "");
    const tokens = await flow.exchangeCode(
      resumed.searchParams.get("code") ?? "",
      authorization,
      cli,
    );

    expect(loginUrl.pathname).toBe("/login");
    expect(login.status).toBe(302);
    expect(callback.status).toBe(302);
    expect(`${resumed.origin}${resumed.pathname}`).toBe(cli.redirectUri);
    expect(resumed.searchParams.get("state")).toBe("state");
    expect(tokens.status).toBe(200);
    expect(decodeProtectedHeader(tokens.body.access_token ?? "").typ).toBe(
      "at+jwt",
    );
    expect(decodeJwt(tokens.body.access_token ?? "").aud).toContain(
      cli.resource,
    );
  });
});
