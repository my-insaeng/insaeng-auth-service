import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { CompleteSignInUseCase } from "../../../domain/sign-in/use-cases/complete-sign-in-use-case.js";
import type { SignOutUseCase } from "../../../domain/sign-in/use-cases/sign-out-use-case.js";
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

const completeSignInOperation = createRoute({
  method: "get",
  path: "/api/auth/callback/google",
  tags: ["sign-in"],
  summary: "Finish signing in with Google",
  request: {
    query: z.object({
      code: z.string().optional(),
      state: z.string().optional(),
      error: z.string().optional(),
      error_description: z.string().optional(),
      iss: z.string().optional(),
    }),
  },
  responses: {
    302: {
      description:
        "Back to the URL sign-in started with, with the session cookie set, or to its error URL with an `error` code",
      headers: z.object({ Location: z.string() }),
    },
    500: problemResponseSchema("Unexpected error"),
  },
});

const signOutOperation = createRoute({
  method: "post",
  path: "/api/auth/sign-out",
  tags: ["sign-in"],
  summary: "Sign out the browser session",
  responses: {
    200: {
      description: "The session is ended and its cookies expired",
      content: {
        "application/json": {
          schema: z.object({ success: z.literal(true) }),
        },
      },
    },
    500: problemResponseSchema("Unexpected error"),
  },
});

function appendSetCookies(c: Context, setCookies: readonly string[]): void {
  for (const cookie of setCookies) {
    c.header("Set-Cookie", cookie, { append: true });
  }
}

export class SignInRoute implements HttpRoute {
  constructor(
    private readonly startSignIn: StartSignInUseCase,
    private readonly completeSignIn: CompleteSignInUseCase,
    private readonly signOut: SignOutUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    app.openapi(startSignInOperation, async (c) => {
      const { provider, callbackURL } = c.req.valid("json");
      const { location, setCookies } = await this.startSignIn.execute({
        provider,
        redirect: callbackURL,
      });
      appendSetCookies(c, setCookies);
      return c.json({ url: location, redirect: true as const }, 200);
    });

    app.openapi(completeSignInOperation, async (c) => {
      const { location, setCookies } = await this.completeSignIn.execute({
        provider: "google",
        cookie: c.req.header("cookie"),
        query: c.req.valid("query"),
      });
      appendSetCookies(c, setCookies);
      return c.redirect(location, 302);
    });

    app.openapi(signOutOperation, async (c) => {
      const { setCookies } = await this.signOut.execute({
        cookie: c.req.header("cookie"),
      });
      appendSetCookies(c, setCookies);
      return c.json({ success: true as const }, 200);
    });
  }
}
