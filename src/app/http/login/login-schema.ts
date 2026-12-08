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
  sig: z
    .string()
    .optional()
    .openapi({
      param: { name: "sig", in: "query" },
      description:
        "Signature over the OAuth authorization query; when present, every other query parameter except redirect is passed back to the authorization server, which answers 400 if the signature does not match",
    }),
  exp: z
    .string()
    .optional()
    .openapi({
      param: { name: "exp", in: "query" },
      description:
        "Expiry of the signed authorization query, in seconds since the epoch; an expired query answers 400",
      example: "1765200000",
    }),
  ba_iat: z
    .string()
    .optional()
    .openapi({
      param: { name: "ba_iat", in: "query" },
      description:
        "When the signed authorization query was issued, in milliseconds since the epoch",
      example: "1765199400000",
    }),
});
