import { describe, expect, it } from "vitest";
import { BetterAuthEndpointsRepo } from "../../../src/data/auth-endpoints/auth-endpoints-repo.js";
import {
  flowBaseUrl,
  migratedBetterAuthSource,
} from "../../support/better-auth-flow.js";

const repo = new BetterAuthEndpointsRepo(await migratedBetterAuthSource());

describe("BetterAuthEndpointsRepo discovery metadata", () => {
  it.each(["oauth-authorization-server", "openid-configuration"] as const)(
    "reads the provider's %s metadata",
    async (document) => {
      const metadata = await repo.discoveryMetadata(
        document,
        new Request(`${flowBaseUrl}/.well-known/${document}`),
      );

      expect(metadata).toMatchObject({
        issuer: flowBaseUrl,
        authorization_endpoint: `${flowBaseUrl}/api/auth/oauth2/authorize`,
        token_endpoint: `${flowBaseUrl}/api/auth/oauth2/token`,
        jwks_uri: `${flowBaseUrl}/api/auth/jwks`,
      });
    },
  );
});
