import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { decodeJwt, exportJWK, generateKeyPair, SignJWT } from "jose";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { AuthEndpointsRoute } from "../../../../src/app/http/auth-endpoints/auth-endpoints-route.js";
import {
  HonoHttpServer,
  type HttpAuthentication,
} from "../../../../src/app/http/http-server.js";
import { BetterAuthEndpointsRepo } from "../../../../src/data/auth-endpoints/auth-endpoints-repo.js";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import { ForwardAuthEndpointUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuthSource,
} from "../../../support/better-auth-flow.js";

const source = await migratedBetterAuthSource();
const flow = new BetterAuthFlow(source);
const tokenEndpoint = `${flowBaseUrl}/api/auth/oauth2/token`;
const cli = {
  clientId: "insaeng-cli",
  redirectUri: "http://127.0.0.1:8765/callback",
  resource: "https://notes.apps.example.test",
};
const service = { clientId: "notes-service", kid: "notes-1" };
const { privateKey, publicKey } = await generateKeyPair("EdDSA", {
  crv: "Ed25519",
  extractable: true,
});

class SignedInAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware((_c, next) => next());
  }
}

const app = new HonoHttpServer({
  logger: pino({ level: "silent" }),
  authentication: new SignedInAuthentication(),
  publicRoutes: [
    new AuthEndpointsRoute(
      new ForwardAuthEndpointUseCaseImpl(new BetterAuthEndpointsRepo(source)),
    ),
  ],
}).app;

async function post(
  path: string,
  form: Record<string, string>,
): Promise<Response> {
  return app.request(`${flowBaseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
}

async function registerServiceClient(): Promise<void> {
  const headers = await flow.sessionHeaders(
    PostgresBetterAuthSource.defaultSystemUserId,
  );
  const jwk = { ...(await exportJWK(publicKey)), kid: service.kid };
  await PostgresBetterAuthSource.requestedClientId.run(service.clientId, () =>
    source.auth.api.adminCreateOAuthClient({
      headers,
      body: {
        token_endpoint_auth_method: "private_key_jwt",
        jwks: { keys: [{ ...jwk, alg: "EdDSA", use: "sig" }] },
        grant_types: ["client_credentials"],
        client_credentials_scopes: ["service"],
        skip_consent: true,
        resources: [cli.resource],
      },
    }),
  );
}

function clientAssertion(): Promise<string> {
  return new SignJWT()
    .setProtectedHeader({ alg: "EdDSA", kid: service.kid })
    .setIssuer(service.clientId)
    .setSubject(service.clientId)
    .setAudience(tokenEndpoint)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(privateKey);
}

beforeAll(async () => {
  await flow.registerPublicClient(cli, "insaeng CLI");
  await registerServiceClient();
});

describe("AuthEndpointsRoute", () => {
  it("issues a client-credentials token to a private_key_jwt client", async () => {
    const response = await post("/api/auth/oauth2/token", {
      grant_type: "client_credentials",
      client_id: service.clientId,
      client_assertion_type:
        "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: await clientAssertion(),
      resource: cli.resource,
    });
    const tokens = (await response.json()) as Record<string, string>;

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(decodeJwt(tokens.access_token ?? "")).toMatchObject({
      client_id: service.clientId,
      aud: cli.resource,
      scope: "service",
    });
  });

  it.each([
    ["POST", "/api/auth/oauth2/register"],
    ["POST", "/api/auth/oauth2/introspect"],
    ["GET", "/api/auth/oauth2/token"],
  ])(
    "answers an unlisted %s %s with 404 for a signed-in caller",
    async (method, path) => {
      const response = await app.request(`${flowBaseUrl}${path}`, { method });

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toBe(
        "application/problem+json",
      );
    },
  );
});
