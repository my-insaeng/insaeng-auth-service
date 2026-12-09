import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { AdminGrantsRoute } from "../../../../src/app/http/admin/admin-grants-route.js";
import { HonoHttpServer } from "../../../../src/app/http/http-server.js";
import { SessionAuthenticationMiddleware } from "../../../../src/app/http/session-authentication-middleware.js";
import {
  ClientGrantsAreDeclared,
  UnknownApp,
  UnknownRole,
  UnknownUser,
  type Grant,
} from "../../../../src/domain/grants/grant-entity.js";
import type {
  GrantRoleInput,
  GrantRoleUseCase,
} from "../../../../src/domain/grants/use-cases/grant-role-use-case.js";
import type {
  ListGrantsInput,
  ListGrantsUseCase,
} from "../../../../src/domain/grants/use-cases/list-grants-use-case.js";
import type {
  RevokeRoleInput,
  RevokeRoleUseCase,
} from "../../../../src/domain/grants/use-cases/revoke-role-use-case.js";
import type { ResolveSessionCallerUseCase } from "../../../../src/domain/sessions/use-cases/resolve-session-caller-use-case.js";

const adminCookie = "__Secure-better-auth.session_token=admin";
const admin: Principal = { kind: "user", id: "root", roles: ["admin"] };
const problemContentType = "application/problem+json";
const aliceViewer: Grant = {
  subject: { kind: "user", id: "alice" },
  app: "home",
  role: "viewer",
};

class CookieCallers implements ResolveSessionCallerUseCase {
  execute(cookieHeader: string | undefined): Promise<Principal | undefined> {
    return Promise.resolve(cookieHeader === adminCookie ? admin : undefined);
  }
}

class StubListGrants implements ListGrantsUseCase {
  readonly inputs: ListGrantsInput[] = [];

  constructor(private readonly result: Grant[] | Error) {}

  execute(input: ListGrantsInput): Promise<Grant[]> {
    this.inputs.push(input);
    return this.result instanceof Error
      ? Promise.reject(this.result)
      : Promise.resolve(this.result);
  }
}

class StubChangeGrant implements GrantRoleUseCase, RevokeRoleUseCase {
  readonly inputs: (GrantRoleInput | RevokeRoleInput)[] = [];

  constructor(private readonly failure?: Error) {}

  execute(input: GrantRoleInput | RevokeRoleInput): Promise<void> {
    this.inputs.push(input);
    return this.failure === undefined
      ? Promise.resolve()
      : Promise.reject(this.failure);
  }
}

function buildApp({
  grants = [] as Grant[] | Error,
  grantFailure = undefined as Error | undefined,
  revokeFailure = undefined as Error | undefined,
} = {}) {
  const listGrants = new StubListGrants(grants);
  const grantRole = new StubChangeGrant(grantFailure);
  const revokeRole = new StubChangeGrant(revokeFailure);
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new SessionAuthenticationMiddleware(new CookieCallers()),
    publicRoutes: [],
    routes: [new AdminGrantsRoute(listGrants, grantRole, revokeRole)],
  });
  return { app: server.app, listGrants, grantRole, revokeRole };
}

function post(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { cookie: adminCookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

const asAdmin: RequestInit = { headers: { cookie: adminCookie } };
const revokeAsAdmin: RequestInit = { ...asAdmin, method: "DELETE" };
const revokeAliceViewer =
  "/api/admin/grants?subjectKind=user&subjectId=alice&app=home&role=viewer";

describe("AdminGrantsRoute", () => {
  it("lists every grant for the session's caller", async () => {
    const { app, listGrants } = buildApp({ grants: [aliceViewer] });

    const response = await app.request("/api/admin/grants", asAdmin);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ grants: [aliceViewer] });
    expect(listGrants.inputs).toEqual([{ caller: admin }]);
  });

  it("passes the app and subject filters to the use case", async () => {
    const { app, listGrants } = buildApp();

    const response = await app.request(
      "/api/admin/grants?app=home&subjectKind=client&subjectId=backup",
      asAdmin,
    );

    expect(response.status).toBe(200);
    expect(listGrants.inputs).toEqual([
      { caller: admin, app: "home", subject: { kind: "client", id: "backup" } },
    ]);
  });

  it("answers a subject filter without an id with a 400 problem", async () => {
    const { app, listGrants } = buildApp();

    const response = await app.request(
      "/api/admin/grants?subjectKind=user",
      asAdmin,
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe(problemContentType);
    expect(listGrants.inputs).toEqual([]);
  });

  it("answers a caller without a session with a 401 problem", async () => {
    const { app, listGrants } = buildApp();

    const response = await app.request("/api/admin/grants");

    expect(response.status).toBe(401);
    expect(listGrants.inputs).toEqual([]);
  });

  it("answers Forbidden from listing with a 403 problem", async () => {
    const { app } = buildApp({ grants: new Forbidden("grants:read") });

    const response = await app.request("/api/admin/grants", asAdmin);

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });

  it("grants a role for the session's caller", async () => {
    const { app, grantRole } = buildApp();

    const response = await app.request("/api/admin/grants", post(aliceViewer));

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(grantRole.inputs).toEqual([{ ...aliceViewer, caller: admin }]);
  });

  it.each([
    [new UnknownApp("home"), 422, "App home is not registered or is disabled"],
    [
      new UnknownRole("home", "viewer"),
      422,
      "App home does not define role viewer",
    ],
    [new UnknownUser("ghost-user"), 422, "User ghost-user does not exist"],
    [
      new ClientGrantsAreDeclared("backup"),
      409,
      "Client backup grants are declared on its Client resource",
    ],
    [new Forbidden("grants:write"), 403, "The caller may not grants:write"],
  ])(
    "answers %s from granting with a problem",
    async (error, status, detail) => {
      const { app } = buildApp({ grantFailure: error });

      const response = await app.request(
        "/api/admin/grants",
        post(aliceViewer),
      );

      expect(response.status).toBe(status);
      expect(response.headers.get("content-type")).toBe(problemContentType);
      expect(await response.json()).toMatchObject({
        status,
        detail,
        instance: "/api/admin/grants",
      });
    },
  );

  it("answers a grant without a role with a 400 problem", async () => {
    const { app, grantRole } = buildApp();

    const response = await app.request(
      "/api/admin/grants",
      post({ subject: aliceViewer.subject, app: "home" }),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe(problemContentType);
    expect(grantRole.inputs).toEqual([]);
  });

  it("revokes a role for the session's caller", async () => {
    const { app, revokeRole } = buildApp();

    const response = await app.request(revokeAliceViewer, revokeAsAdmin);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(revokeRole.inputs).toEqual([{ ...aliceViewer, caller: admin }]);
  });

  it.each([
    [new ClientGrantsAreDeclared("alice"), 409],
    [new Forbidden("grants:write"), 403],
  ])("answers %s from revoking with a problem", async (error, status) => {
    const { app } = buildApp({ revokeFailure: error });

    const response = await app.request(revokeAliceViewer, revokeAsAdmin);

    expect(response.status).toBe(status);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });

  it("answers a revoke without a role with a 400 problem", async () => {
    const { app, revokeRole } = buildApp();

    const response = await app.request(
      "/api/admin/grants?subjectKind=user&subjectId=alice&app=home",
      revokeAsAdmin,
    );

    expect(response.status).toBe(400);
    expect(revokeRole.inputs).toEqual([]);
  });
});
