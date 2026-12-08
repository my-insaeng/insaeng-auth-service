import { z } from "@hono/zod-openapi";

function forwardedHeader(name: string, description: string, example: string) {
  return z
    .string()
    .optional()
    .openapi({ param: { name, in: "header" }, description, example });
}

export const VerifyHeadersSchema = z.object({
  "x-forwarded-host": forwardedHeader(
    "X-Forwarded-Host",
    "The host the original request was sent to, which names the App",
    "notes.apps.example.test",
  ),
  "x-forwarded-method": forwardedHeader(
    "X-Forwarded-Method",
    "The original request's method",
    "GET",
  ),
  "x-forwarded-proto": forwardedHeader(
    "X-Forwarded-Proto",
    "The original request's scheme",
    "https",
  ),
  "x-forwarded-uri": forwardedHeader(
    "X-Forwarded-Uri",
    "The original request's path and query",
    "/notes?page=2",
  ),
  accept: forwardedHeader(
    "Accept",
    "The original request's Accept header",
    "text/html",
  ),
  authorization: forwardedHeader(
    "Authorization",
    "The original request's bearer token, if any",
    "Bearer eyJhbGciOiJFZERTQSJ9...",
  ),
  cookie: forwardedHeader(
    "Cookie",
    "The original request's cookies, including the session cookie",
    "__Secure-better-auth.session_token=abc",
  ),
  origin: forwardedHeader(
    "Origin",
    "The original request's Origin header",
    "https://notes.apps.example.test",
  ),
  "sec-fetch-site": forwardedHeader(
    "Sec-Fetch-Site",
    "The original request's Sec-Fetch-Site header",
    "same-origin",
  ),
});

export type VerifyHeaders = z.infer<typeof VerifyHeadersSchema>;
