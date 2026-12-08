import { describe, expect, it } from "vitest";
import type { AuthEndpointsRepo } from "../../../../src/domain/auth-endpoints/auth-endpoints-repo.js";
import { HandleAuthRequestUseCaseImpl } from "../../../../src/domain/auth-endpoints/use-cases/handle-auth-request-use-case.js";

class RecordingAuthEndpointsRepo implements AuthEndpointsRepo {
  readonly requests: Request[] = [];
  readonly response = Response.json({ ok: true });

  handle(request: Request): Promise<Response> {
    this.requests.push(request);
    return Promise.resolve(this.response);
  }
}

function buildHandleAuthRequest() {
  const repo = new RecordingAuthEndpointsRepo();
  return { handleAuthRequest: new HandleAuthRequestUseCaseImpl(repo), repo };
}

describe("HandleAuthRequestUseCaseImpl", () => {
  it.each([
    "/api/auth/ok",
    "/api/auth/sign-in/social",
    "/api/auth/administrators",
  ])("hands %s to the auth endpoints", async (path) => {
    const { handleAuthRequest, repo } = buildHandleAuthRequest();
    const request = new Request(`https://auth.test${path}`);

    const response = await handleAuthRequest.execute(request);

    expect(response).toBe(repo.response);
    expect(repo.requests).toEqual([request]);
  });

  it.each([
    "/api/auth/admin",
    "/api/auth/admin/",
    "/api/auth/admin/list-users",
    "/api/auth/admin/list-users/",
    "/api/auth/admin/ban-user?userId=1",
    "/api/auth/%61dmin/list-users",
    "/api/auth/%2561dmin/list-users",
    "/api/auth/admin%2Flist-users",
    "/api/auth//admin/list-users",
    "/api/auth/Admin/List-Users",
  ])("blocks the admin endpoint %s", async (path) => {
    const { handleAuthRequest, repo } = buildHandleAuthRequest();

    const response = await handleAuthRequest.execute(
      new Request(`https://auth.test${path}`, { method: "POST" }),
    );

    expect(response).toBeUndefined();
    expect(repo.requests).toHaveLength(0);
  });
});
