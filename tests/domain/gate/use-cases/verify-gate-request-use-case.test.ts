import { describe, expect, it } from "vitest";
import type {
  GateDecision,
  GateDenialReason,
} from "../../../../src/domain/gate/gate-decision-entity.js";
import {
  VerifyGateRequestUseCaseImpl,
  type VerifyGateRequestInput,
} from "../../../../src/domain/gate/use-cases/verify-gate-request-use-case.js";
import type { Grant } from "../../../../src/domain/grants/grant-entity.js";
import type { PrincipalRolesQuery } from "../../../../src/domain/grants/principal-roles-repo.js";
import type { App } from "../../../../src/domain/registry/registry-entity.js";
import type { Session } from "../../../../src/domain/sessions/session-entity.js";
import { FakeBearerVerifyRepo } from "../../../support/authz-decisions/fake-repo.js";
import { FakePrincipalRolesRepo } from "../../../support/grants/fake-principal-roles-repo.js";
import { aUserGrant } from "../../../support/grants/fake-repo.js";
import {
  anApp,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";
import {
  aSession,
  FakeSessionsRepo,
} from "../../../support/sessions/fake-repo.js";
import { FakeTokenMinterRepo } from "../../../support/tokens/fake-repo.js";

const notes = anApp();
const cookieHeader = "__Secure-better-auth.session_token=abc";
const renewedCookie = `${cookieHeader}; Max-Age=604800`;
const now = new Date("2026-01-01T00:00:00.000Z");
const htmlAccept = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8";
const loginLocation =
  "https://auth.apps.jaewonyang.com/login?redirect=https%3A%2F%2Fnotes.apps.jaewonyang.com%2Fnotes%3Fid%3D1";
const todoOwner = aUserGrant({
  app: "https://todo.apps.jaewonyang.com",
  role: "owner",
});

interface GateWorld {
  readonly apps?: App[];
  readonly session?: Session;
  readonly grants?: Grant[];
}

class CountingPrincipalRolesRepo extends FakePrincipalRolesRepo {
  readonly queries: PrincipalRolesQuery[] = [];

  override rolesFor(query: PrincipalRolesQuery) {
    this.queries.push(query);
    return super.rolesFor(query);
  }
}

function buildVerifyGateRequest({
  apps = [notes],
  session = aSession(),
  grants = [aUserGrant(), todoOwner],
}: GateWorld = {}) {
  const bearers = new FakeBearerVerifyRepo().accept(
    "token-for-notes",
    notes.identity,
    { kind: "client", id: "backup", roles: ["reader"] },
  );
  const principalRoles = new CountingPrincipalRolesRepo({
    users: [session.user],
    apps,
    grants,
  });
  const tokenMinter = new FakeTokenMinterRepo();
  const verifyGateRequest = new VerifyGateRequestUseCaseImpl(
    new FakeRegistryStoreRepo({ apps }),
    bearers,
    new FakeSessionsRepo({ [cookieHeader]: session }, [renewedCookie]),
    principalRoles,
    tokenMinter,
    {
      loginUrl: "https://auth.apps.jaewonyang.com/login",
      redirectRule: {
        parentDomain: "apps.jaewonyang.com",
        fallback: "https://auth.apps.jaewonyang.com",
      },
    },
    () => now,
  );
  const verify = (input: Partial<VerifyGateRequestInput>) =>
    verifyGateRequest.execute({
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
  return { bearers, principalRoles, tokenMinter, verify };
}

const minted: GateDecision = {
  outcome: "pass",
  authorization: "Bearer minted-for-alice",
  setCookies: [renewedCookie],
};
const signIn: GateDecision = {
  outcome: "redirect",
  location: loginLocation,
  setCookies: [],
};

function denied(
  status: 401 | 403,
  reason: GateDenialReason,
  setCookies: readonly string[] = [],
): GateDecision {
  return { outcome: "deny", status, reason, setCookies };
}

const outcomes: {
  readonly name: string;
  readonly world?: GateWorld;
  readonly request: Partial<VerifyGateRequestInput>;
  readonly decision: GateDecision;
}[] = [
  {
    name: "an unknown app",
    request: { host: "todo.apps.jaewonyang.com", cookieHeader },
    decision: denied(403, "unknown_app"),
  },
  {
    name: "a disabled app",
    world: { apps: [{ ...notes, enabled: false }] },
    request: { authorizationHeader: "Bearer token-for-notes" },
    decision: denied(403, "unknown_app"),
  },
  {
    name: "no host",
    request: { host: undefined, cookieHeader },
    decision: denied(403, "unknown_app"),
  },
  {
    name: "a valid bearer token, passed through as sent",
    request: {
      host: "Notes.Apps.JaewonYang.com.",
      method: "POST",
      authorizationHeader: "bearer  token-for-notes ",
    },
    decision: {
      outcome: "pass",
      authorization: "bearer  token-for-notes ",
      setCookies: [],
    },
  },
  {
    name: "a bad bearer token, even with a session",
    request: {
      acceptHeader: htmlAccept,
      authorizationHeader: "Bearer forged",
      cookieHeader,
    },
    decision: denied(401, "invalid_bearer"),
  },
  {
    name: "an authorization header that is not a bearer token",
    request: { authorizationHeader: "Basic dXNlcjpwYXNz" },
    decision: denied(401, "invalid_bearer"),
  },
  {
    name: "a session with a role",
    request: { cookieHeader },
    decision: minted,
  },
  {
    name: "a same-origin unsafe session request",
    request: {
      method: "POST",
      cookieHeader,
      originHeader: "HTTPS://Notes.apps.jaewonyang.com ",
    },
    decision: minted,
  },
  {
    name: "a same-origin Sec-Fetch-Site unsafe session request",
    request: {
      method: "DELETE",
      cookieHeader,
      secFetchSiteHeader: "same-origin",
    },
    decision: minted,
  },
  {
    name: "a session with no role, even an admin's",
    world: { session: aSession({ roles: ["admin"] }), grants: [todoOwner] },
    request: { cookieHeader, acceptHeader: htmlAccept },
    decision: denied(403, "no_role", [renewedCookie]),
  },
  {
    name: "a banned user",
    world: { session: aSession({ banned: true }) },
    request: { cookieHeader, acceptHeader: htmlAccept },
    decision: denied(403, "banned", [renewedCookie]),
  },
  {
    name: "a user whose ban has lapsed",
    world: { session: aSession({ banned: true, banExpires: now }) },
    request: { cookieHeader },
    decision: minted,
  },
  {
    name: "a cross-site unsafe session request",
    request: {
      method: "DELETE",
      cookieHeader,
      originHeader: "https://todo.apps.jaewonyang.com",
      secFetchSiteHeader: "same-site",
    },
    decision: denied(403, "cross_site_request", [renewedCookie]),
  },
  {
    name: "a session request with no method",
    request: { method: undefined, cookieHeader },
    decision: denied(403, "cross_site_request", [renewedCookie]),
  },
  {
    name: "no credential on an HTML request",
    request: { acceptHeader: htmlAccept, authorizationHeader: " " },
    decision: signIn,
  },
  {
    name: "no credential on a non-HTML request",
    request: { acceptHeader: "application/json", cookieHeader: "" },
    decision: denied(401, "no_credentials"),
  },
  {
    name: "an unknown session on an HTML request",
    request: { acceptHeader: htmlAccept, cookieHeader: "other=1" },
    decision: { ...signIn, setCookies: [renewedCookie] },
  },
  {
    name: "an expired session on a non-HTML request",
    world: { session: aSession({}, now) },
    request: { cookieHeader },
    decision: denied(401, "no_live_session", [renewedCookie]),
  },
  {
    name: "an unsafe original URL on an HTML request",
    request: {
      acceptHeader: htmlAccept,
      originalUrl: "https://evil.example.com/",
    },
    decision: {
      outcome: "redirect",
      location:
        "https://auth.apps.jaewonyang.com/login?redirect=https%3A%2F%2Fauth.apps.jaewonyang.com",
      setCookies: [],
    },
  },
];

describe("VerifyGateRequestUseCaseImpl", () => {
  it.each(outcomes)("decides $name", async ({ world, request, decision }) => {
    const { tokenMinter, verify } = buildVerifyGateRequest(world);

    await expect(verify(request)).resolves.toEqual(decision);
    expect(tokenMinter.minted).toHaveLength(decision === minted ? 1 : 0);
  });

  it("reads the roles once and mints a five-minute token from them", async () => {
    const { principalRoles, tokenMinter, verify } = buildVerifyGateRequest();

    await verify({ cookieHeader });

    expect(principalRoles.queries).toEqual([
      { subject: { kind: "user", id: "alice" }, app: notes.identity },
    ]);
    expect(tokenMinter.minted).toEqual([
      {
        claims: {
          sub: "alice",
          aud: notes.identity,
          roles: ["reader"],
          email: "alice@example.com",
          name: "Alice",
        },
        lifetimeSeconds: 300,
      },
    ]);
  });

  it("verifies a bearer token against the app, and none for an unknown app", async () => {
    const known = buildVerifyGateRequest();
    const unknown = buildVerifyGateRequest({ apps: [] });
    const request = { authorizationHeader: "Bearer token-for-notes" };

    await known.verify(request);
    await unknown.verify(request);

    expect(known.bearers.verified).toEqual([
      { token: "token-for-notes", audience: notes.identity },
    ]);
    expect(unknown.bearers.verified).toEqual([]);
  });
});
