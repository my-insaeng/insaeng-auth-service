import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { AuthEnv } from "@insaeng/auth/hono";
import type { Client } from "../../../domain/registry/registry-entity.js";
import type {
  ReadRegistryStatusOutput,
  ReadRegistryStatusUseCase,
} from "../../../domain/registry/use-cases/read-registry-status-use-case.js";
import {
  permissionSecuritySchema,
  unauthenticatedResponseSchema,
} from "../auth-schema.js";
import type { HttpRoute } from "../http-server.js";
import { validationErrorHandler } from "../problem-error-handler.js";
import { problemResponseSchema } from "../problem-schema.js";
import {
  type RegistryStatusResponse,
  RegistryStatusSchema,
} from "./admin-registry-schema.js";

const readRegistryStatusOperation = createRoute({
  method: "get",
  path: "/api/admin/registry",
  tags: ["admin"],
  summary: "Read every app's and client's sync status and the inert grants",
  security: permissionSecuritySchema("registry:read"),
  responses: {
    200: {
      description: "The registry as last synced",
      content: { "application/json": { schema: RegistryStatusSchema } },
    },
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not read the registry"),
    500: problemResponseSchema("Unexpected error"),
  },
});

function toClientResponse({
  id,
  type,
  redirectUris,
  grantTypes,
  apps,
  grants,
  enabled,
}: Client): RegistryStatusResponse["clients"][number]["client"] {
  return {
    id,
    type,
    redirectUris: [...redirectUris],
    grantTypes: [...grantTypes],
    apps: [...apps],
    grants: grants.map(({ app, roles }) => ({ app, roles: [...roles] })),
    enabled,
  };
}

function toRegistryStatusResponse({
  lastSyncedAt,
  apps,
  clients,
  inertGrants,
}: ReadRegistryStatusOutput): RegistryStatusResponse {
  return {
    ...(lastSyncedAt === undefined
      ? {}
      : { lastSyncedAt: lastSyncedAt.toISOString() }),
    apps: apps.map(({ app, status }) => ({
      app: { ...app, roles: [...app.roles] },
      status,
    })),
    clients: clients.map(({ client, status }) => ({
      client: toClientResponse(client),
      status,
    })),
    inertGrants: inertGrants.map(({ app, grants }) => ({
      app,
      grants: [...grants],
    })),
  };
}

export class AdminRegistryRoute implements HttpRoute {
  constructor(private readonly readRegistryStatus: ReadRegistryStatusUseCase) {}

  register(app: OpenAPIHono): void {
    const routes = new OpenAPIHono<AuthEnv>({
      defaultHook: validationErrorHandler,
    });

    routes.openapi(readRegistryStatusOperation, async (c) => {
      const registry = await this.readRegistryStatus.execute({
        caller: c.var.principal,
      });
      return c.json(toRegistryStatusResponse(registry), 200);
    });

    app.route("/", routes);
  }
}
