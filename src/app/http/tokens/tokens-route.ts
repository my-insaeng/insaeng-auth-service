import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { Unauthenticated } from "@insaeng/auth/domain";
import type { GetJwksUseCase } from "../../../domain/tokens/use-cases/get-jwks-use-case.js";
import type { IssueAccessTokenUseCase } from "../../../domain/tokens/use-cases/issue-access-token-use-case.js";
import type { HttpRoute } from "../http-server.js";
import { problemResponseSchema } from "../problem-schema.js";

const JwksSchema = z
  .object({
    keys: z.array(
      z.object({
        kid: z.string(),
        kty: z.string(),
        alg: z.string(),
        crv: z.string().optional(),
        x: z.string().optional(),
      }),
    ),
  })
  .openapi("Jwks");

const getJwksOperation = createRoute({
  method: "get",
  path: "/api/auth/jwks",
  tags: ["tokens"],
  summary: "Get the public keys that verify auth's tokens",
  responses: {
    200: {
      description:
        "The JSON Web Key Set, including keys still in their rotation grace period",
      content: { "application/json": { schema: JwksSchema } },
    },
    500: problemResponseSchema("Unexpected error"),
  },
});

const getTokenOperation = createRoute({
  method: "get",
  path: "/api/auth/token",
  tags: ["tokens"],
  summary: "Exchange the browser's session for a JWT",
  responses: {
    200: {
      description:
        "A JWT for the signed-in user, with the session cookie refreshed when it is due",
      content: {
        "application/json": { schema: z.object({ token: z.string() }) },
      },
    },
    401: problemResponseSchema("No live session"),
    500: problemResponseSchema("Unexpected error"),
  },
});

export class TokensRoute implements HttpRoute {
  constructor(
    private readonly getJwks: GetJwksUseCase,
    private readonly issueAccessToken: IssueAccessTokenUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    app.openapi(getJwksOperation, async (c) => {
      const jwks = await this.getJwks.execute();
      return c.json({ keys: [...jwks.keys] }, 200);
    });
    app.openapi(getTokenOperation, async (c) => {
      const issued = await this.issueAccessToken.execute(
        c.req.header("cookie"),
      );
      if (issued === undefined) {
        throw new Unauthenticated();
      }
      for (const cookie of issued.setCookies) {
        c.header("Set-Cookie", cookie, { append: true });
      }
      return c.json({ token: issued.token }, 200);
    });
  }
}
