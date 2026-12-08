import { describe, expect, it } from "vitest";
import type {
  DiscoveryDocument,
  DiscoveryMetadata,
} from "../../../../src/domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../../../src/domain/auth-endpoints/auth-endpoints-repo.js";
import { GetDiscoveryMetadataUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/get-discovery-metadata-use-case.js";

const baseUrl = "https://auth.apps.example.test";

class StubAuthEndpointsRepo implements AuthEndpointsRepo {
  readonly requested: [DiscoveryDocument, Request][] = [];

  constructor(private readonly metadata: DiscoveryMetadata) {}

  forward(): Promise<Response> {
    return Promise.reject(new Error("not forwarded in these tests"));
  }

  discoveryMetadata(
    document: DiscoveryDocument,
    request: Request,
  ): Promise<DiscoveryMetadata> {
    this.requested.push([document, request]);
    return Promise.resolve(this.metadata);
  }
}

describe("GetDiscoveryMetadataUseCaseImpl", () => {
  it("asks the repo for the requested document", async () => {
    const repo = new StubAuthEndpointsRepo({ issuer: baseUrl });
    const request = new Request(`${baseUrl}/.well-known/openid-configuration`);

    await new GetDiscoveryMetadataUseCaseImpl(repo).execute({
      document: "openid-configuration",
      request,
    });

    expect(repo.requested).toEqual([["openid-configuration", request]]);
  });

  it("advertises only the endpoints the allowlist serves", async () => {
    const repo = new StubAuthEndpointsRepo({
      issuer: baseUrl,
      token_endpoint: `${baseUrl}/api/auth/oauth2/token`,
      device_authorization_endpoint: `${baseUrl}/api/auth/device/code`,
      introspection_endpoint: `${baseUrl}/api/auth/oauth2/introspect`,
      end_session_endpoint: `${baseUrl}/api/auth/oauth2/end-session`,
      registration_endpoint: "not a url",
      scopes_supported: ["openid"],
    });

    const metadata = await new GetDiscoveryMetadataUseCaseImpl(repo).execute({
      document: "oauth-authorization-server",
      request: new Request(`${baseUrl}/.well-known/oauth-authorization-server`),
    });

    expect(metadata).toEqual({
      issuer: baseUrl,
      token_endpoint: `${baseUrl}/api/auth/oauth2/token`,
      device_authorization_endpoint: `${baseUrl}/api/auth/device/code`,
      scopes_supported: ["openid"],
    });
  });

  it("drops a jwks_uri the allowlist does not serve", async () => {
    const repo = new StubAuthEndpointsRepo({
      issuer: baseUrl,
      jwks_uri: `${baseUrl}/api/auth/unserved-jwks`,
    });

    const metadata = await new GetDiscoveryMetadataUseCaseImpl(repo).execute({
      document: "openid-configuration",
      request: new Request(`${baseUrl}/.well-known/openid-configuration`),
    });

    expect(metadata).toEqual({ issuer: baseUrl });
  });
});
