import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { StartSignInUseCase } from "../../../domain/sign-in/use-cases/start-sign-in-use-case.js";
import type { HttpRoute } from "../http-server.js";
import { problemResponseSchema } from "../problem-schema.js";

const startSignInOperation = createRoute({
  method: "post",
  path: "/api/auth/sign-in/social",
  tags: ["sign-in"],
  summary: "Start signing in with a social provider",
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            provider: z.literal("google"),
            callbackURL: z.string().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      description:
        "The provider's sign-in URL to send the browser to, with the sign-in state cookie set",
      content: {
        "application/json": {
          schema: z.object({ url: z.url(), redirect: z.literal(true) }),
        },
      },
    },
    400: problemResponseSchema("Invalid sign-in request"),
    500: problemResponseSchema("Unexpected error"),
  },
});

export class SignInRoute implements HttpRoute {
  constructor(private readonly startSignIn: StartSignInUseCase) {}

  register(app: OpenAPIHono): void {
    app.openapi(startSignInOperation, async (c) => {
      const { provider, callbackURL } = c.req.valid("json");
      const { location, setCookies } = await this.startSignIn.execute({
        provider,
        redirect: callbackURL,
      });
      for (const cookie of setCookies) {
        c.header("Set-Cookie", cookie, { append: true });
      }
      return c.json({ url: location, redirect: true as const }, 200);
    });
  }
}
