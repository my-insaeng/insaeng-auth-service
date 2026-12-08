import { describe, expect, it } from "vitest";
import {
  type DiscoveryMetadata,
  NotFound,
} from "../../../../src/domain/auth-endpoints/auth-endpoint-entity.js";
import type { AuthEndpointsRepo } from "../../../../src/domain/auth-endpoints/auth-endpoints-repo.js";
import { ForwardAuthEndpointUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";

const baseUrl = "https://auth.apps.example.test";

class RecordingAuthEndpointsRepo implements AuthEndpointsRepo {
  readonly forwarded: Request[] = [];

  forward(request: Request): Promise<Response> {
    this.forwarded.push(request);
    return Promise.resolve(new Response("forwarded", { status: 201 }));
  }

  discoveryMetadata(): Promise<DiscoveryMetadata> {
    return Promise.resolve({});
  }
}

describe("ForwardAuthEndpointUseCaseImpl", () => {
  it("forwards a listed endpoint and returns the provider's response unchanged", async () => {
    const repo = new RecordingAuthEndpointsRepo();
    const request = new Request(`${baseUrl}/api/auth/oauth2/token`, {
      method: "POST",
    });

    const response = await new ForwardAuthEndpointUseCaseImpl(repo).execute(
      request,
    );

    expect(repo.forwarded).toEqual([request]);
    expect(response.status).toBe(201);
    await expect(response.text()).resolves.toBe("forwarded");
  });

  it.each([
    ["POST", "/api/auth/oauth2/register"],
    ["GET", "/api/auth/oauth2/token"],
    ["GET", "/api/auth/admin/list-users"],
  ])("refuses %s %s without forwarding it", async (method, path) => {
    const repo = new RecordingAuthEndpointsRepo();

    await expect(
      new ForwardAuthEndpointUseCaseImpl(repo).execute(
        new Request(`${baseUrl}${path}`, { method }),
      ),
    ).rejects.toEqual(new NotFound(method, path));
    expect(repo.forwarded).toEqual([]);
  });
});
