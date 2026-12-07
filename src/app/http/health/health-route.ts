import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { HttpRoute } from "../http-server.js";
import { problemResponseSchema } from "../problem-schema.js";
import { HealthStatusSchema, ReadyStatusSchema } from "./health-schema.js";

export type ReadinessCheck = () => boolean | Promise<boolean>;

const unexpected = problemResponseSchema("Unexpected error");

const healthzOperation = createRoute({
  method: "get",
  path: "/healthz",
  tags: ["health"],
  summary: "Liveness probe",
  responses: {
    200: {
      description: "The process is up",
      content: { "application/json": { schema: HealthStatusSchema } },
    },
    500: unexpected,
  },
});

const readyzOperation = createRoute({
  method: "get",
  path: "/readyz",
  tags: ["health"],
  summary: "Readiness probe",
  responses: {
    200: {
      description: "Dependencies are ready",
      content: { "application/json": { schema: ReadyStatusSchema } },
    },
    503: {
      description: "Dependencies are not ready",
      content: { "application/json": { schema: ReadyStatusSchema } },
    },
    500: unexpected,
  },
});

export class HealthRoute implements HttpRoute {
  constructor(private readonly ready: ReadinessCheck) {}

  register(app: OpenAPIHono): void {
    app.openapi(healthzOperation, (c) =>
      c.json({ status: "ok" as const }, 200),
    );
    app.openapi(readyzOperation, async (c) =>
      (await this.ready())
        ? c.json({ status: "ready" as const }, 200)
        : c.json({ status: "not_ready" as const }, 503),
    );
  }
}
