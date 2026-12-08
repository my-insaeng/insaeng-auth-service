import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { AuthEnv } from "@insaeng/auth/hono";
import type { BanUserUseCase } from "../../../domain/users/use-cases/ban-user-use-case.js";
import type { ListUsersUseCase } from "../../../domain/users/use-cases/list-users-use-case.js";
import { CannotBanSelf, NotFound } from "../../../domain/users/user-entity.js";
import {
  permissionSecuritySchema,
  unauthenticatedResponseSchema,
} from "../auth-schema.js";
import type { HttpRoute } from "../http-server.js";
import {
  createProblemErrorHandler,
  validationErrorHandler,
} from "../problem-error-handler.js";
import { problemResponseSchema } from "../problem-schema.js";
import {
  AdminUserListSchema,
  AdminUserParamsSchema,
  BanSchema,
} from "./admin-users-schema.js";

const listUsersOperation = createRoute({
  method: "get",
  path: "/api/admin/users",
  tags: ["admin"],
  summary: "List every user",
  security: permissionSecuritySchema("users:list"),
  responses: {
    200: {
      description: "Every user, admins included",
      content: { "application/json": { schema: AdminUserListSchema } },
    },
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not list users"),
    500: problemResponseSchema("Unexpected error"),
  },
});

const setBanOperation = createRoute({
  method: "put",
  path: "/api/admin/users/{id}/ban",
  tags: ["admin"],
  summary: "Ban a user or lift their ban",
  security: permissionSecuritySchema("users:ban"),
  request: {
    params: AdminUserParamsSchema,
    body: {
      required: true,
      content: { "application/json": { schema: BanSchema } },
    },
  },
  responses: {
    204: { description: "The user's ban is set" },
    400: problemResponseSchema("Invalid ban request"),
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not ban users"),
    404: problemResponseSchema("No user has this id"),
    409: problemResponseSchema("The caller tried to ban themselves"),
    500: problemResponseSchema("Unexpected error"),
  },
});

const usersErrorHandler = createProblemErrorHandler((error) => {
  if (error instanceof NotFound) {
    return { status: 404, detail: error.message };
  }
  if (error instanceof CannotBanSelf) {
    return { status: 409, detail: error.message };
  }
  return undefined;
});

export class AdminUsersRoute implements HttpRoute {
  constructor(
    private readonly listUsers: ListUsersUseCase,
    private readonly banUser: BanUserUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    const routes = new OpenAPIHono<AuthEnv>({
      defaultHook: validationErrorHandler,
    });
    routes.onError(usersErrorHandler);

    routes.openapi(listUsersOperation, async (c) => {
      const users = await this.listUsers.execute({ caller: c.var.principal });
      return c.json(
        {
          users: users.map(({ id, email, name, role, banned }) => ({
            id,
            email,
            name,
            role,
            banned,
          })),
        },
        200,
      );
    });

    routes.openapi(setBanOperation, async (c) => {
      await this.banUser.execute({
        id: c.req.valid("param").id,
        banned: c.req.valid("json").banned,
        caller: c.var.principal,
      });
      return c.body(null, 204);
    });

    app.route("/", routes);
  }
}
