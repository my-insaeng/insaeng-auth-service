import { Unauthenticated } from "@insaeng/auth/domain";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";
import { TokensRoute } from "../../../../src/app/http/tokens/tokens-route.js";
import type {
  IssuedAccessToken,
  Jwks,
} from "../../../../src/domain/tokens/token-entity.js";
import type { GetJwksUseCase } from "../../../../src/domain/tokens/use-cases/get-jwks-use-case.js";
import type { IssueAccessTokenUseCase } from "../../../../src/domain/tokens/use-cases/issue-access-token-use-case.js";
import { aJwks } from "../../../support/tokens/fake-repo.js";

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

class StubGetJwks implements GetJwksUseCase {
  execute(): Promise<Jwks> {
    return Promise.resolve(aJwks);
  }
}

class StubIssueAccessToken implements IssueAccessTokenUseCase {
  execute(
    requestCookieHeader: string | undefined,
  ): Promise<IssuedAccessToken | undefined> {
    return Promise.resolve(
      requestCookieHeader === cookieHeader
        ? { token: "jwt", setCookies: [refreshedCookie] }
        : undefined,
    );
  }
}

function buildApp() {
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [
      new TokensRoute(new StubGetJwks(), new StubIssueAccessToken()),
    ],
  });
  return server.app;
}

describe("TokensRoute", () => {
  it("serves the JWKS without credentials", async () => {
    const response = await buildApp().request("/api/auth/jwks");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(aJwks);
  });

  it("exchanges a session cookie for a token and the refreshed cookie", async () => {
    const response = await buildApp().request("/api/auth/token", {
      headers: { cookie: cookieHeader },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ token: "jwt" });
    expect(response.headers.getSetCookie()).toEqual([refreshedCookie]);
  });

  it("answers a request without a live session with a 401 problem", async () => {
    const response = await buildApp().request("/api/auth/token");

    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json",
    );
  });
});
