import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { GetCurrentSessionUseCase } from "../../../domain/sessions/use-cases/get-current-session-use-case.js";
import type { HttpRoute } from "../http-server.js";
import { problemResponseSchema } from "../problem-schema.js";

const timestamp = z.iso.datetime();

const SessionSchema = z
  .object({
    session: z.object({
      id: z.string(),
      userId: z.string(),
      expiresAt: timestamp,
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
      impersonatedBy: z.string().nullable(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
    user: z.object({
      id: z.string(),
      email: z.string(),
      name: z.string(),
      image: z.string().nullable(),
      emailVerified: z.boolean(),
      role: z.string().nullable(),
      banned: z.boolean(),
      banReason: z.string().nullable(),
      banExpires: timestamp.nullable(),
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
  })
  .openapi("Session");

const getSessionOperation = createRoute({
  method: "get",
  path: "/api/auth/get-session",
  tags: ["sessions"],
  summary: "Get the signed-in browser's session",
  responses: {
    200: {
      description:
        "The session the session cookie names, or null, with the session cookie refreshed when it is due",
      content: {
        "application/json": { schema: SessionSchema.nullable() },
      },
    },
    500: problemResponseSchema("Unexpected error"),
  },
});

export class SessionRoute implements HttpRoute {
  constructor(private readonly getCurrentSession: GetCurrentSessionUseCase) {}

  register(app: OpenAPIHono): void {
    app.openapi(getSessionOperation, async (c) => {
      const { current, setCookies } = await this.getCurrentSession.execute(
        c.req.header("cookie"),
      );
      for (const cookie of setCookies) {
        c.header("Set-Cookie", cookie, { append: true });
      }
      return c.json(current, 200);
    });
  }
}
