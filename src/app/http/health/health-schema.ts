import { z } from "@hono/zod-openapi";

export const HealthStatusSchema = z
  .object({ status: z.literal("ok") })
  .openapi("HealthStatus");

export const ReadyStatusSchema = z
  .object({ status: z.enum(["ready", "not_ready"]) })
  .openapi("ReadyStatus");
