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
import type { Jwks } from "../../../../src/domain/tokens/token-entity.js";
import type { GetJwksUseCase } from "../../../../src/domain/tokens/use-cases/get-jwks-use-case.js";

const jwks: Jwks = {
  keys: [{ kid: "key-1", kty: "OKP", alg: "EdDSA", crv: "Ed25519", x: "abc" }],
};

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
    return Promise.resolve(jwks);
  }
}

function buildApp() {
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [new TokensRoute(new StubGetJwks())],
  });
  return server.app;
}

describe("TokensRoute", () => {
  it("serves the JWKS without credentials", async () => {
    const response = await buildApp().request("/api/auth/jwks");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(jwks);
  });
});
