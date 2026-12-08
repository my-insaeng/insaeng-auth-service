import { OpenAPIHono } from "@hono/zod-openapi";
import {
  authEndpoints,
  NotFound,
} from "../../../domain/auth-endpoints/auth-endpoint-entity.js";
import type { ForwardAuthEndpointUseCase } from "../../../domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import type { HttpRoute } from "../http-server.js";
import { createProblemErrorHandler } from "../problem-error-handler.js";

const authEndpointsErrorHandler = createProblemErrorHandler((error) =>
  error instanceof NotFound
    ? { status: 404, detail: error.message }
    : undefined,
);

export class AuthEndpointsRoute implements HttpRoute {
  constructor(
    private readonly forwardAuthEndpoint: ForwardAuthEndpointUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    const endpoints = new OpenAPIHono();
    endpoints.onError(authEndpointsErrorHandler);

    for (const { method, path } of authEndpoints) {
      endpoints.on(method, path, (c) =>
        this.forwardAuthEndpoint.execute(c.req.raw),
      );
      app.openAPIRegistry.registerPath({
        method: method === "GET" ? "get" : "post",
        path,
        tags: ["auth-endpoints"],
        summary: `Forward ${method} ${path} to the auth provider`,
        responses: {
          default: {
            description: "The auth provider's response, passed through as is",
          },
        },
      });
    }

    app.route("/", endpoints);
  }
}
