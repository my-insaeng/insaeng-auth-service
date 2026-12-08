import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { AdminRegistryRoute } from "../../../../src/app/http/admin/admin-registry-route.js";
import { HonoHttpServer } from "../../../../src/app/http/http-server.js";
import { SessionAuthenticationMiddleware } from "../../../../src/app/http/session-authentication-middleware.js";
import type {
  ReadRegistryStatusInput,
  ReadRegistryStatusOutput,
  ReadRegistryStatusUseCase,
} from "../../../../src/domain/registry/use-cases/read-registry-status-use-case.js";
import type { ResolveSessionCallerUseCase } from "../../../../src/domain/sessions/use-cases/resolve-session-caller-use-case.js";
import { aServiceClient, anApp } from "../../../support/registry/fake-repos.js";

const adminCookie = "__Secure-better-auth.session_token=admin";
const admin: Principal = { kind: "user", id: "root", roles: ["admin"] };
const notes = "https://notes.apps.jaewonyang.com";

class CookieCallers implements ResolveSessionCallerUseCase {
  execute(cookieHeader: string | undefined): Promise<Principal | undefined> {
    return Promise.resolve(cookieHeader === adminCookie ? admin : undefined);
  }
}

class StubReadRegistryStatus implements ReadRegistryStatusUseCase {
  readonly inputs: ReadRegistryStatusInput[] = [];

  constructor(private readonly result: ReadRegistryStatusOutput | Error) {}

  execute(input: ReadRegistryStatusInput): Promise<ReadRegistryStatusOutput> {
    this.inputs.push(input);
    return this.result instanceof Error
      ? Promise.reject(this.result)
      : Promise.resolve(this.result);
  }
}

function buildApp(result: ReadRegistryStatusOutput | Error) {
  const readRegistryStatus = new StubReadRegistryStatus(result);
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new SessionAuthenticationMiddleware(new CookieCallers()),
    publicRoutes: [],
    routes: [new AdminRegistryRoute(readRegistryStatus)],
  });
  return { app: server.app, readRegistryStatus };
}

function readRegistry(app: ReturnType<typeof buildApp>["app"]) {
  return app.request("/api/admin/registry", {
    headers: { cookie: adminCookie },
  });
}

describe("AdminRegistryRoute", () => {
  it("answers a registry never synced without statuses or a sync time", async () => {
    const { app, readRegistryStatus } = buildApp({
      apps: [{ app: anApp() }],
      clients: [],
      inertGrants: [],
    });

    const response = await readRegistry(app);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      apps: [
        {
          app: {
            identity: notes,
            name: "notes",
            displayName: "Notes",
            roles: [{ name: "reader", description: "Reads notes" }],
            enabled: true,
          },
        },
      ],
      clients: [],
      inertGrants: [],
    });
    expect(readRegistryStatus.inputs).toEqual([{ caller: admin }]);
  });

  it("answers a synced registry with its conflicts and inert grants", async () => {
    const inertGrant = {
      subject: { kind: "user" as const, id: "user-1" },
      app: notes,
      role: "writer",
    };
    const { app } = buildApp({
      lastSyncedAt: new Date("2026-12-01T10:00:00.000Z"),
      apps: [{ app: anApp(), status: { outcome: "ready", inertGrants: 1 } }],
      clients: [
        {
          client: aServiceClient(),
          status: {
            outcome: "conflict",
            reason: "UnknownApp",
            message: "App https://ghost.apps.jaewonyang.com is not registered",
            inertGrants: 0,
          },
        },
      ],
      inertGrants: [{ app: notes, grants: [inertGrant] }],
    });

    const response = await readRegistry(app);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      lastSyncedAt: "2026-12-01T10:00:00.000Z",
      apps: [{ app: { name: "notes" }, status: { outcome: "ready" } }],
      clients: [
        {
          client: {
            id: "notes-service",
            type: "service",
            grants: [{ app: notes, roles: ["reader"] }],
            enabled: true,
          },
          status: {
            outcome: "conflict",
            reason: "UnknownApp",
            message: "App https://ghost.apps.jaewonyang.com is not registered",
            inertGrants: 0,
          },
        },
      ],
      inertGrants: [{ app: notes, grants: [inertGrant] }],
    });
  });

  it("answers Forbidden with a 403 problem", async () => {
    const { app } = buildApp(new Forbidden("registry:read"));

    const response = await readRegistry(app);

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json",
    );
    expect(await response.json()).toMatchObject({
      status: 403,
      instance: "/api/admin/registry",
    });
  });
});
