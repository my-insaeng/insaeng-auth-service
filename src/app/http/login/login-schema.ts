import { z } from "@hono/zod-openapi";

export const LoginQuerySchema = z.object({
  redirect: z
    .string()
    .optional()
    .openapi({
      param: { name: "redirect", in: "query" },
      description:
        "Where to send the browser after sign-in; a disallowed or missing value falls back to the service's base URL",
      example: "https://notes.apps.example.test/",
    }),
});
