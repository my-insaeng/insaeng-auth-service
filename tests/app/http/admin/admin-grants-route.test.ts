import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { AdminGrantsRoute } from "../../../../src/app/http/admin/admin-grants-route.js";
import { HonoHttpServer } from "../../../../src/app/http/http-server.js";
import { SessionAuthenticationMiddleware } from "../../../../src/app/http/session-authentication-middleware.js";
import type { Grant } from "../../../../src/domain/grants/grant-entity.js";
import type {
  ListGrantsInput,
  ListGrantsUseCase,
} from "../../../../src/domain/grants/use-cases/list-grants-use-case.js";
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

function buildApp(grants: Grant[] | Error = []) {
  const listGrants = new StubListGrants(grants);
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new SessionAuthenticationMiddleware(new CookieCallers()),
    publicRoutes: [],
    routes: [new AdminGrantsRoute(listGrants)],
  });
  return { app: server.app, listGrants };
}

const asAdmin: RequestInit = { headers: { cookie: adminCookie } };

describe("AdminGrantsRoute", () => {
  it("lists every grant for the session's caller", async () => {
    const { app, listGrants } = buildApp([aliceViewer]);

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
    const { app } = buildApp(new Forbidden("grants:read"));

    const response = await app.request("/api/admin/grants", asAdmin);

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });
});
