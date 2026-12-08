import { z } from "@hono/zod-openapi";

function forwardedHeader(description: string, example: string) {
  return z
    .string()
    .optional()
    .openapi({ param: { in: "header" }, description, example });
}

export const VerifyHeadersSchema = z.object({
  "x-forwarded-host": forwardedHeader(
    "The host the original request was sent to, which names the App",
    "notes.apps.example.test",
  ),
  "x-forwarded-method": forwardedHeader("The original request's method", "GET"),
  "x-forwarded-proto": forwardedHeader(
    "The original request's scheme",
    "https",
  ),
  "x-forwarded-uri": forwardedHeader(
    "The original request's path and query",
    "/notes?page=2",
  ),
  accept: forwardedHeader("The original request's Accept header", "text/html"),
  authorization: forwardedHeader(
    "The original request's bearer token, if any",
    "Bearer eyJhbGciOiJFZERTQSJ9...",
  ),
  cookie: forwardedHeader(
    "The original request's cookies, including the session cookie",
    "__Secure-better-auth.session_token=abc",
  ),
  origin: forwardedHeader(
    "The original request's Origin header",
    "https://notes.apps.example.test",
  ),
  "sec-fetch-site": forwardedHeader(
    "The original request's Sec-Fetch-Site header",
    "same-origin",
  ),
});

export type VerifyHeaders = z.infer<typeof VerifyHeadersSchema>;
