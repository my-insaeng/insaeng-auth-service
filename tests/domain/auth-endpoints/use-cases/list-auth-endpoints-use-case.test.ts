import { describe, expect, it } from "vitest";
import type {
  AuthEndpoint,
  DiscoveryMetadata,
} from "../../../../src/domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../../../src/domain/auth-endpoints/auth-endpoints-repo.js";
import { ListAuthEndpointsUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/list-auth-endpoints-use-case.js";

class ListingAuthEndpointsRepo implements AuthEndpointsRepo {
  constructor(private readonly listed: readonly AuthEndpoint[]) {}

  endpoints(): readonly AuthEndpoint[] {
    return this.listed;
  }

  forward(): Promise<Response> {
    return Promise.reject(new Error("not forwarded in these tests"));
  }

  discoveryMetadata(): Promise<DiscoveryMetadata> {
    return Promise.resolve({});
  }
}

describe("ListAuthEndpointsUseCaseImpl", () => {
  it("lists the endpoints the repo serves", () => {
    const listed: readonly AuthEndpoint[] = [
      { method: "POST", path: "/api/auth/oauth2/token" },
      { method: "GET", path: "/api/auth/jwks" },
    ];

    expect(
      new ListAuthEndpointsUseCaseImpl(
        new ListingAuthEndpointsRepo(listed),
      ).execute(),
    ).toEqual(listed);
  });
});
