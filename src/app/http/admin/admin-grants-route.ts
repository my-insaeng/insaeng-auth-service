import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { AuthEnv } from "@insaeng/auth/hono";
import type { ListGrantsUseCase } from "../../../domain/grants/use-cases/list-grants-use-case.js";
import {
  permissionSecuritySchema,
  unauthenticatedResponseSchema,
} from "../auth-schema.js";
import type { HttpRoute } from "../http-server.js";
import { validationErrorHandler } from "../problem-error-handler.js";
import { problemResponseSchema } from "../problem-schema.js";
import {
  GrantListSchema,
  ListGrantsQuerySchema,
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

export class AdminGrantsRoute implements HttpRoute {
  constructor(private readonly listGrants: ListGrantsUseCase) {}

  register(app: OpenAPIHono): void {
    const routes = new OpenAPIHono<AuthEnv>({
      defaultHook: validationErrorHandler,
    });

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

    app.route("/", routes);
  }
}
