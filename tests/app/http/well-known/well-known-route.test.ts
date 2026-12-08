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
import { WellKnownRoute } from "../../../../src/app/http/well-known/well-known-route.js";
import type { DiscoveryMetadata } from "../../../../src/domain/auth-endpoints/auth-endpoint-entity.js";
import type {
  GetDiscoveryMetadataInput,
  GetDiscoveryMetadataUseCase,
} from "../../../../src/domain/auth-endpoints/use-cases/get-discovery-metadata-use-case.js";

const metadata = {
  issuer: "https://auth.apps.example.test",
  jwks_uri: "https://auth.apps.example.test/api/auth/jwks",
};

class RejectingAuthentication implements HttpAuthentication {
  readonly securitySchemes = {};

  middleware(): MiddlewareHandler {
    return createMiddleware(() => {
      throw new Unauthenticated();
    });
  }
}

class RecordingGetDiscoveryMetadata implements GetDiscoveryMetadataUseCase {
  readonly inputs: GetDiscoveryMetadataInput[] = [];

  execute(input: GetDiscoveryMetadataInput): Promise<DiscoveryMetadata> {
    this.inputs.push(input);
    return Promise.resolve(metadata);
  }
}

function buildApp(): {
  app: OpenAPIHono;
  getDiscoveryMetadata: RecordingGetDiscoveryMetadata;
} {
  const getDiscoveryMetadata = new RecordingGetDiscoveryMetadata();
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new RejectingAuthentication(),
    publicRoutes: [new WellKnownRoute(getDiscoveryMetadata)],
  });
  return { app: server.app, getDiscoveryMetadata };
}

describe("WellKnownRoute", () => {
  it.each(["oauth-authorization-server", "openid-configuration"] as const)(
    "serves the %s metadata at the host root without credentials",
    async (document) => {
      const { app, getDiscoveryMetadata } = buildApp();

      const response = await app.request(`/.well-known/${document}`);

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual(metadata);
      expect(
        getDiscoveryMetadata.inputs.map((input) => input.document),
      ).toEqual([document]);
    },
  );
});
