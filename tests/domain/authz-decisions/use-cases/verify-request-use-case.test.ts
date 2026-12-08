import { describe, expect, it } from "vitest";
import type {
  AuthzDecision,
  AuthzDenialReason,
} from "../../../../src/domain/authz-decisions/authz-decision-entity.js";
import type {
  DecideAuthzInput,
  DecideAuthzUseCase,
} from "../../../../src/domain/authz-decisions/use-cases/decide-authz-use-case.js";
import {
  VerifyRequestUseCaseImpl,
  type VerifyRequestInput,
} from "../../../../src/domain/authz-decisions/use-cases/verify-request-use-case.js";

const notes = "https://notes.apps.jaewonyang.com";
const bearerAllow: AuthzDecision = {
  outcome: "allow",
  app: notes,
  credential: "bearer",
  principal: { kind: "client", id: "backup", roles: ["reader"] },
};

class StubDecideAuthzUseCase implements DecideAuthzUseCase {
  readonly inputs: DecideAuthzInput[] = [];

  constructor(private readonly decision: AuthzDecision) {}

  execute(input: DecideAuthzInput): Promise<AuthzDecision> {
    this.inputs.push(input);
    return Promise.resolve(this.decision);
  }
}

function buildVerifyRequest(decision: AuthzDecision) {
  const decideAuthz = new StubDecideAuthzUseCase(decision);
  const verifyRequest = new VerifyRequestUseCaseImpl(decideAuthz, {
    loginUrl: "https://auth.apps.jaewonyang.com/login",
    redirectRule: {
      parentDomain: "apps.jaewonyang.com",
      fallback: "https://auth.apps.jaewonyang.com",
    },
  });
  const verify = (input: Partial<VerifyRequestInput> = {}) =>
    verifyRequest.execute({
      host: "notes.apps.jaewonyang.com",
      method: "GET",
      originalUrl: "https://notes.apps.jaewonyang.com/notes?id=1",
      acceptHeader: undefined,
      authorizationHeader: undefined,
      cookieHeader: undefined,
      originHeader: undefined,
      secFetchSiteHeader: undefined,
      ...input,
    });
  return { decideAuthz, verify };
}

function denial(reason: AuthzDenialReason): AuthzDecision {
  return { outcome: "deny", reason };
}

const htmlAccept = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8";

describe("VerifyRequestUseCaseImpl", () => {
  it("decides from the request's host and credentials", async () => {
    const { decideAuthz, verify } = buildVerifyRequest(bearerAllow);

    await verify({ authorizationHeader: "Bearer t", cookieHeader: "c=1" });

    expect(decideAuthz.inputs).toEqual([
      expect.objectContaining({
        host: "notes.apps.jaewonyang.com",
        authorizationHeader: "Bearer t",
        cookieHeader: "c=1",
      }),
    ]);
  });

  it("passes an allowed bearer token through unchanged", async () => {
    const { verify } = buildVerifyRequest(bearerAllow);

    await expect(
      verify({ method: "POST", authorizationHeader: "bearer  t-1 " }),
    ).resolves.toEqual({ verdict: "pass", authorization: "bearer  t-1 " });
  });

  it("does not pass an allowed session yet", async () => {
    const { verify } = buildVerifyRequest({
      ...bearerAllow,
      credential: "session",
    });

    await expect(verify({ cookieHeader: "c=1" })).rejects.toThrow(
      "Session pass-through is not supported yet",
    );
  });

  it.each(["no_credentials", "no_live_session"] as const)(
    "redirects an HTML request with %s to login",
    async (reason) => {
      const { verify } = buildVerifyRequest(denial(reason));

      await expect(verify({ acceptHeader: htmlAccept })).resolves.toEqual({
        verdict: "redirect",
        location:
          "https://auth.apps.jaewonyang.com/login?redirect=https%3A%2F%2Fnotes.apps.jaewonyang.com%2Fnotes%3Fid%3D1",
      });
    },
  );

  it("redirects to login with the fallback for an unsafe original URL", async () => {
    const { verify } = buildVerifyRequest(denial("no_credentials"));

    await expect(
      verify({
        acceptHeader: htmlAccept,
        originalUrl: "https://evil.example.com/",
      }),
    ).resolves.toEqual({
      verdict: "redirect",
      location:
        "https://auth.apps.jaewonyang.com/login?redirect=https%3A%2F%2Fauth.apps.jaewonyang.com",
    });
  });

  it.each(["no_credentials", "no_live_session"] as const)(
    "rejects a non-HTML request with %s as 401",
    async (reason) => {
      const { verify } = buildVerifyRequest(denial(reason));

      await expect(
        verify({ acceptHeader: "application/json" }),
      ).resolves.toEqual({ verdict: "reject", status: 401, reason });
    },
  );

  it.each([
    { reason: "invalid_bearer", status: 401 },
    { reason: "unknown_app", status: 403 },
    { reason: "banned", status: 403 },
    { reason: "no_role", status: 403 },
  ] as const)(
    "rejects $reason as $status even for HTML",
    async ({ reason, status }) => {
      const { verify } = buildVerifyRequest(denial(reason));

      await expect(verify({ acceptHeader: htmlAccept })).resolves.toEqual({
        verdict: "reject",
        status,
        reason,
      });
    },
  );
});
