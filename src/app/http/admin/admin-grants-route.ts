import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { AuthEnv } from "@insaeng/auth/hono";
import {
  ClientGrantsAreDeclared,
  UnknownApp,
  UnknownRole,
  UnknownUser,
} from "../../../domain/grants/grant-entity.js";
import type { GrantRoleUseCase } from "../../../domain/grants/use-cases/grant-role-use-case.js";
import type { ListGrantsUseCase } from "../../../domain/grants/use-cases/list-grants-use-case.js";
import type { RevokeRoleUseCase } from "../../../domain/grants/use-cases/revoke-role-use-case.js";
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
  GrantListSchema,
  GrantSchema,
  ListGrantsQuerySchema,
  RevokeGrantQuerySchema,
} from "./admin-grants-schema.js";

const listGrantsOperation = createRoute({
  method: "get",
  path: "/api/admin/grants",
  tags: ["admin"],
  summary: "List grants, optionally for one app or subject",
  security: permissionSecuritySchema("grants:read"),
  request: { query: ListGrantsQuerySchema },
  responses: {
    200: {
      description: "The matching grants",
      content: { "application/json": { schema: GrantListSchema } },
    },
    400: problemResponseSchema("Invalid filters"),
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not read grants"),
    500: problemResponseSchema("Unexpected error"),
  },
});

const grantRoleOperation = createRoute({
  method: "post",
  path: "/api/admin/grants",
  tags: ["admin"],
  summary: "Grant a user a role in an app",
  security: permissionSecuritySchema("grants:write"),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: GrantSchema } },
    },
  },
  responses: {
    204: { description: "The user holds the role" },
    400: problemResponseSchema("Invalid grant"),
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not write grants"),
    409: problemResponseSchema("Client grants are declared in Git"),
    422: problemResponseSchema(
      "The app or role is not registered, or the user does not exist",
    ),
    500: problemResponseSchema("Unexpected error"),
  },
});

const revokeRoleOperation = createRoute({
  method: "delete",
  path: "/api/admin/grants",
  tags: ["admin"],
  summary: "Revoke a user's role in an app",
  security: permissionSecuritySchema("grants:write"),
  request: { query: RevokeGrantQuerySchema },
  responses: {
    204: { description: "The user no longer holds the role" },
    400: problemResponseSchema("Invalid grant"),
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not write grants"),
    409: problemResponseSchema("Client grants are declared in Git"),
    500: problemResponseSchema("Unexpected error"),
  },
});

const grantsErrorHandler = createProblemErrorHandler((error) => {
  if (
    error instanceof UnknownApp ||
    error instanceof UnknownRole ||
    error instanceof UnknownUser
  ) {
    return { status: 422, detail: error.message };
  }
  if (error instanceof ClientGrantsAreDeclared) {
    return { status: 409, detail: error.message };
  }
  return undefined;
});

export class AdminGrantsRoute implements HttpRoute {
  constructor(
    private readonly listGrants: ListGrantsUseCase,
    private readonly grantRole: GrantRoleUseCase,
    private readonly revokeRole: RevokeRoleUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    const routes = new OpenAPIHono<AuthEnv>({
      defaultHook: validationErrorHandler,
    });
    routes.onError(grantsErrorHandler);

    routes.openapi(listGrantsOperation, async (c) => {
      const { app, subjectKind, subjectId } = c.req.valid("query");
      const grants = await this.listGrants.execute({
        caller: c.var.principal,
        ...(app === undefined ? {} : { app }),
        ...(subjectKind === undefined || subjectId === undefined
          ? {}
          : { subject: { kind: subjectKind, id: subjectId } }),
      });
      return c.json(
        {
          grants: grants.map(({ subject, app, role }) => ({
            subject: { kind: subject.kind, id: subject.id },
            app,
            role,
          })),
        },
        200,
      );
    });

    routes.openapi(grantRoleOperation, async (c) => {
      await this.grantRole.execute({
        ...c.req.valid("json"),
        caller: c.var.principal,
      });
      return c.body(null, 204);
    });

    routes.openapi(revokeRoleOperation, async (c) => {
      const { subjectKind, subjectId, app, role } = c.req.valid("query");
      await this.revokeRole.execute({
        subject: { kind: subjectKind, id: subjectId },
        app,
        role,
        caller: c.var.principal,
      });
      return c.body(null, 204);
    });

    app.route("/", routes);
  }
}
