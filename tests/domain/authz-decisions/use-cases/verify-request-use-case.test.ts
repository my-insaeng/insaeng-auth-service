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
import type { AccessTokenClaims } from "../../../../src/domain/tokens/token-entity.js";
import type {
  BuildClaimsInput,
  BuildClaimsUseCase,
} from "../../../../src/domain/tokens/use-cases/build-claims-use-case.js";
import { FakeTokenMinterRepo } from "../../../support/tokens/fake-repo.js";

const notes = "https://notes.apps.jaewonyang.com";
const aliceClaims: AccessTokenClaims = {
  sub: "alice",
  aud: notes,
  roles: ["reader"],
  email: "alice@example.com",
  name: "Alice",
};
const sessionAllow: AuthzDecision = {
  outcome: "allow",
  app: notes,
  credential: "session",
  principal: { kind: "user", id: "alice", roles: ["reader"] },
};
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

class StubBuildClaimsUseCase implements BuildClaimsUseCase {
  readonly inputs: BuildClaimsInput[] = [];

  constructor(private readonly claims: AccessTokenClaims | undefined) {}

  execute(input: BuildClaimsInput): Promise<AccessTokenClaims | undefined> {
    this.inputs.push(input);
    return Promise.resolve(this.claims);
  }
}

function buildVerifyRequest(
  decision: AuthzDecision,
  claims: AccessTokenClaims | null = aliceClaims,
) {
  const decideAuthz = new StubDecideAuthzUseCase(decision);
  const buildClaims = new StubBuildClaimsUseCase(claims ?? undefined);
  const tokenMinter = new FakeTokenMinterRepo();
  const verifyRequest = new VerifyRequestUseCaseImpl(
    decideAuthz,
    buildClaims,
    tokenMinter,
    {
      loginUrl: "https://auth.apps.jaewonyang.com/login",
      redirectRule: {
        parentDomain: "apps.jaewonyang.com",
        fallback: "https://auth.apps.jaewonyang.com",
      },
    },
  );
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
  return { decideAuthz, buildClaims, tokenMinter, verify };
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
    const { tokenMinter, verify } = buildVerifyRequest(bearerAllow);

    await expect(
      verify({ method: "POST", authorizationHeader: "bearer  t-1 " }),
    ).resolves.toEqual({ outcome: "pass", authorization: "bearer  t-1 " });
    expect(tokenMinter.minted).toEqual([]);
  });

  it("mints a five-minute token for an allowed session", async () => {
    const { buildClaims, tokenMinter, verify } =
      buildVerifyRequest(sessionAllow);

    await expect(verify({ cookieHeader: "c=1" })).resolves.toEqual({
      outcome: "pass",
      authorization: "Bearer minted-for-alice",
    });
    expect(buildClaims.inputs).toEqual([
      { subject: { kind: "user", id: "alice" }, app: notes },
    ]);
    expect(tokenMinter.minted).toEqual([
      { claims: aliceClaims, lifetimeSeconds: 300 },
    ]);
  });

  it.each(["HEAD", "OPTIONS", "get"])(
    "skips the CSRF check for a %s session request",
    async (method) => {
      const { verify } = buildVerifyRequest(sessionAllow);

      await expect(verify({ method })).resolves.toMatchObject({
        outcome: "pass",
      });
    },
  );

  it.each([
    { originHeader: "https://notes.apps.jaewonyang.com" },
    { originHeader: "HTTPS://Notes.apps.jaewonyang.com " },
    { secFetchSiteHeader: "same-origin" },
  ])("passes an unsafe session request from the app: %o", async (headers) => {
    const { verify } = buildVerifyRequest(sessionAllow);

    await expect(verify({ method: "POST", ...headers })).resolves.toMatchObject(
      { outcome: "pass" },
    );
  });

  it.each([
    { method: "DELETE" },
    { method: "DELETE", originHeader: "https://evil.example.com" },
    { method: "DELETE", originHeader: "https://todo.apps.jaewonyang.com" },
    { method: "DELETE", originHeader: "null" },
    { method: "DELETE", secFetchSiteHeader: "same-site" },
    { method: "DELETE", secFetchSiteHeader: "cross-site" },
    { method: undefined },
  ])("denies a cross-site unsafe session request: %o", async (headers) => {
    const { tokenMinter, verify } = buildVerifyRequest(sessionAllow);

    await expect(verify(headers)).resolves.toEqual({
      outcome: "deny",
      status: 403,
      reason: "cross_site_request",
    });
    expect(tokenMinter.minted).toEqual([]);
  });

  it("treats a session whose user has no claims as no live session", async () => {
    const { tokenMinter, verify } = buildVerifyRequest(sessionAllow, null);

    await expect(verify({ acceptHeader: "application/json" })).resolves.toEqual(
      { outcome: "deny", status: 401, reason: "no_live_session" },
    );
    expect(tokenMinter.minted).toEqual([]);
  });

  it.each(["no_credentials", "no_live_session"] as const)(
    "redirects an HTML request with %s to login",
    async (reason) => {
      const { verify } = buildVerifyRequest(denial(reason));

      await expect(verify({ acceptHeader: htmlAccept })).resolves.toEqual({
        outcome: "redirect",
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
      outcome: "redirect",
      location:
        "https://auth.apps.jaewonyang.com/login?redirect=https%3A%2F%2Fauth.apps.jaewonyang.com",
    });
  });

  it.each(["no_credentials", "no_live_session"] as const)(
    "denies a non-HTML request with %s as 401",
    async (reason) => {
      const { verify } = buildVerifyRequest(denial(reason));

      await expect(
        verify({ acceptHeader: "application/json" }),
      ).resolves.toEqual({ outcome: "deny", status: 401, reason });
    },
  );

  it.each([
    { reason: "invalid_bearer", status: 401 },
    { reason: "unknown_app", status: 403 },
    { reason: "banned", status: 403 },
    { reason: "no_role", status: 403 },
  ] as const)(
    "denies $reason as $status even for HTML",
    async ({ reason, status }) => {
      const { verify } = buildVerifyRequest(denial(reason));

      await expect(verify({ acceptHeader: htmlAccept })).resolves.toEqual({
        outcome: "deny",
        status,
        reason,
      });
    },
  );
});
