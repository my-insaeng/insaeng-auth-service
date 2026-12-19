import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ForwardAuthEndpointUseCase } from "../../../domain/auth-endpoints/use-cases/forward-auth-endpoint-use-case.js";
import type { ListAuthEndpointsUseCase } from "../../../domain/auth-endpoints/use-cases/list-auth-endpoints-use-case.js";
import type { HttpRoute } from "../http-server.js";

export class AuthEndpointsRoute implements HttpRoute {
  constructor(
    private readonly listAuthEndpoints: ListAuthEndpointsUseCase,
    private readonly forwardAuthEndpoint: ForwardAuthEndpointUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    for (const { method, path } of this.listAuthEndpoints.execute()) {
      app.on(method, path, (c) => this.forwardAuthEndpoint.execute(c.req.raw));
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
  }
}
