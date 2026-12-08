import { z } from "@hono/zod-openapi";

export const AdminUserSchema = z
  .object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    role: z.enum(["user", "admin"]),
    banned: z.boolean(),
  })
  .openapi("AdminUser");

export const AdminUserListSchema = z
  .object({ users: z.array(AdminUserSchema) })
  .openapi("AdminUserList");

export const AdminUserParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .openapi({ param: { name: "id", in: "path" }, example: "user-1" }),
});

export const BanSchema = z
  .object({
    banned: z.boolean().openapi({
      description:
        "True bans the user and ends their sessions; false lifts the ban",
    }),
  })
  .openapi("Ban");
