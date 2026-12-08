import type { OpenAPIHono } from "@hono/zod-openapi";
import type { HandleAuthRequestUseCase } from "../../../domain/auth-endpoints/use-cases/handle-auth-request-use-case.js";
import type { HttpRoute } from "../http-server.js";

export class BetterAuthRoute implements HttpRoute {
  constructor(private readonly handleAuthRequest: HandleAuthRequestUseCase) {}

  register(app: OpenAPIHono): void {
    app.all(
      "/api/auth/*",
      async (c) =>
        (await this.handleAuthRequest.execute(c.req.raw)) ?? c.notFound(),
    );
  }
}
