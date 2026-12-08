import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { StartSignInUseCase } from "../../../domain/sign-in/use-cases/start-sign-in-use-case.js";
import type { HttpRoute } from "../http-server.js";
import { problemResponseSchema } from "../problem-schema.js";
import { LoginQuerySchema } from "./login-schema.js";

function signedAuthorizationQuery(url: string): string | undefined {
  const query = new URL(url).searchParams;
  if (!query.has("sig")) {
    return undefined;
  }
  query.delete("redirect");
  return query.toString();
}

const loginOperation = createRoute({
  method: "get",
  path: "/login",
  tags: ["sign-in"],
  summary:
    "Start Google sign-in, then resume the OAuth authorization or return to the redirect",
  request: { query: LoginQuerySchema },
  responses: {
    302: {
      description:
        "Sends the browser to Google's sign-in page, with the sign-in state cookie set",
      headers: z.object({ Location: z.url() }),
    },
    400: problemResponseSchema("Invalid login request"),
    500: problemResponseSchema("Unexpected error"),
  },
});

export class LoginRoute implements HttpRoute {
  constructor(private readonly startSignIn: StartSignInUseCase) {}

  register(app: OpenAPIHono): void {
    app.openapi(loginOperation, async (c) => {
      const { redirect } = c.req.valid("query");
      const { location, setCookies } = await this.startSignIn.execute({
        provider: "google",
        redirect,
        oauthQuery: signedAuthorizationQuery(c.req.url),
      });
      for (const cookie of setCookies) {
        c.header("Set-Cookie", cookie, { append: true });
      }
      return c.redirect(location, 302);
    });
  }
}
