import { describe, expect, it } from "vitest";
import type {
  AuthEndpoint,
  DiscoveryDocument,
  DiscoveryMetadata,
} from "../../../../src/domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../../../src/domain/auth-endpoints/auth-endpoints-repo.js";
import { GetDiscoveryMetadataUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/get-discovery-metadata-use-case.js";

const baseUrl = "https://auth.apps.example.test";

class StubAuthEndpointsRepo implements AuthEndpointsRepo {
  readonly requested: [DiscoveryDocument, Request][] = [];

  constructor(private readonly metadata: DiscoveryMetadata) {}

  endpoints(): readonly AuthEndpoint[] {
    return [];
  }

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
  it("returns the repo's metadata for the requested document", async () => {
    const served = {
      issuer: baseUrl,
      token_endpoint: `${baseUrl}/api/auth/oauth2/token`,
    };
    const repo = new StubAuthEndpointsRepo(served);
    const request = new Request(`${baseUrl}/.well-known/openid-configuration`);

    const metadata = await new GetDiscoveryMetadataUseCaseImpl(repo).execute({
      document: "openid-configuration",
      request,
    });

    expect(repo.requested).toEqual([["openid-configuration", request]]);
    expect(metadata).toEqual(served);
  });
});
