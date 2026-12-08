import type { OpenAPIHono } from "@hono/zod-openapi";
import type { HttpRoute } from "../http-server.js";

export type AuthHandler = (request: Request) => Promise<Response>;

const adminPrefix = "/api/auth/admin";

function decodeFully(path: string): string {
  let decoded = path;
  for (;;) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return decoded;
    }
    if (next === decoded) {
      return decoded;
    }
    decoded = next;
  }
}

function isAdminPath(rawPath: string): boolean {
  const path = decodeFully(rawPath).replaceAll(/\/+/g, "/").toLowerCase();
  return path === adminPrefix || path.startsWith(`${adminPrefix}/`);
}

export class BetterAuthRoute implements HttpRoute {
  constructor(private readonly handler: AuthHandler) {}

  register(app: OpenAPIHono): void {
    app.all("/api/auth/*", (c) =>
      isAdminPath(new URL(c.req.url).pathname)
        ? c.notFound()
        : this.handler(c.req.raw),
    );
  }
}
