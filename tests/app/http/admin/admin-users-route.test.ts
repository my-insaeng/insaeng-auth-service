import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { AdminUsersRoute } from "../../../../src/app/http/admin/admin-users-route.js";
import { HonoHttpServer } from "../../../../src/app/http/http-server.js";
import { SessionAuthenticationMiddleware } from "../../../../src/app/http/session-authentication-middleware.js";
import type {
  ResolvedSessionCaller,
  ResolveSessionCallerUseCase,
} from "../../../../src/domain/sessions/use-cases/resolve-session-caller-use-case.js";
import type {
  BanUserInput,
  BanUserUseCase,
} from "../../../../src/domain/users/use-cases/ban-user-use-case.js";
import type {
  ListUsersInput,
  ListUsersUseCase,
} from "../../../../src/domain/users/use-cases/list-users-use-case.js";
import {
  CannotBanSelf,
  NotFound,
  type User,
} from "../../../../src/domain/users/user-entity.js";
import { aUser } from "../../../support/users/fake-repo.js";

const adminCookie = "__Secure-better-auth.session_token=admin";
const admin: Principal = { kind: "user", id: "root", roles: ["admin"] };
const problemContentType = "application/problem+json";

class CookieCallers implements ResolveSessionCallerUseCase {
  execute(cookieHeader: string | undefined): Promise<ResolvedSessionCaller> {
    return Promise.resolve({
      caller: cookieHeader === adminCookie ? admin : undefined,
      setCookies: [],
    });
  }
}

class StubListUsers implements ListUsersUseCase {
  readonly inputs: ListUsersInput[] = [];

  constructor(private readonly result: User[] | Error) {}

  execute(input: ListUsersInput): Promise<User[]> {
    this.inputs.push(input);
    return this.result instanceof Error
      ? Promise.reject(this.result)
      : Promise.resolve(this.result);
  }
}

class StubBanUser implements BanUserUseCase {
  readonly inputs: BanUserInput[] = [];

  constructor(private readonly failure?: Error) {}

  execute(input: BanUserInput): Promise<void> {
    this.inputs.push(input);
    return this.failure === undefined
      ? Promise.resolve()
      : Promise.reject(this.failure);
  }
}

function buildApp({
  users = [] as User[] | Error,
  banFailure = undefined as Error | undefined,
} = {}) {
  const listUsers = new StubListUsers(users);
  const banUser = new StubBanUser(banFailure);
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new SessionAuthenticationMiddleware(
      new CookieCallers(),
      "__Secure-better-auth.session_token",
    ),
    publicRoutes: [],
    routes: [new AdminUsersRoute(listUsers, banUser)],
  });
  return { app: server.app, listUsers, banUser };
}

function setBan(body: unknown): RequestInit {
  return {
    method: "PUT",
    headers: { cookie: adminCookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

describe("AdminUsersRoute", () => {
  it("lists users for the session's caller", async () => {
    const { app, listUsers } = buildApp({
      users: [aUser({ role: "admin", banned: true })],
    });

    const response = await app.request("/api/admin/users", {
      headers: { cookie: adminCookie },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      users: [
        {
          id: "user-1",
          email: "alice@example.com",
          name: "Alice",
          role: "admin",
          banned: true,
        },
      ],
    });
    expect(listUsers.inputs).toEqual([{ caller: admin }]);
  });

  it("answers a caller without a session with a 401 problem", async () => {
    const { app, listUsers } = buildApp();

    const response = await app.request("/api/admin/users");

    expect(response.status).toBe(401);
    expect(listUsers.inputs).toEqual([]);
  });

  it("answers Forbidden from listing with a 403 problem", async () => {
    const { app } = buildApp({ users: new Forbidden("users:list") });

    const response = await app.request("/api/admin/users", {
      headers: { cookie: adminCookie },
    });

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });

  it.each([true, false])(
    "sets banned to %s for the session's caller",
    async (banned) => {
      const { app, banUser } = buildApp();

      const response = await app.request(
        "/api/admin/users/user-1/ban",
        setBan({ banned }),
      );

      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expect(banUser.inputs).toEqual([{ id: "user-1", banned, caller: admin }]);
    },
  );

  it.each([
    [new NotFound("ghost"), 404, "User ghost not found"],
    [new CannotBanSelf("root"), 409, "User root cannot ban themselves"],
    [new Forbidden("users:ban"), 403, "The caller may not users:ban"],
  ])(
    "answers %s from banning with a problem",
    async (error, status, detail) => {
      const { app } = buildApp({ banFailure: error });

      const response = await app.request(
        "/api/admin/users/ghost/ban",
        setBan({ banned: true }),
      );

      expect(response.status).toBe(status);
      expect(response.headers.get("content-type")).toBe(problemContentType);
      expect(await response.json()).toMatchObject({
        status,
        detail,
        instance: "/api/admin/users/ghost/ban",
      });
    },
  );

  it("answers a ban without a boolean with a 400 problem", async () => {
    const { app, banUser } = buildApp();

    const response = await app.request(
      "/api/admin/users/user-1/ban",
      setBan({ banned: "yes" }),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe(problemContentType);
    expect(banUser.inputs).toEqual([]);
  });
});
