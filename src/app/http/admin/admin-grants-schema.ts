import { z } from "@hono/zod-openapi";

export const GrantSchema = z
  .object({
    userId: z.string().min(1).openapi({ example: "user-1" }),
    app: z.string().min(1).openapi({ example: "home" }),
    role: z.string().min(1).openapi({ example: "viewer" }),
  })
  .openapi("Grant");

export const GrantListSchema = z
  .object({ grants: z.array(GrantSchema) })
  .openapi("GrantList");

const userIdQuery = z
  .string()
  .min(1)
  .openapi({ param: { name: "userId", in: "query" }, example: "user-1" });

const appQuery = z
  .string()
  .min(1)
  .openapi({ param: { name: "app", in: "query" }, example: "home" });

export const RevokeGrantQuerySchema = z.object({
  userId: userIdQuery,
  app: appQuery,
  role: z
    .string()
    .min(1)
    .openapi({ param: { name: "role", in: "query" }, example: "viewer" }),
});
