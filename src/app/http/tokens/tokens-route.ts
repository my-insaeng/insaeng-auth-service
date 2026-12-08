import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { GetJwksUseCase } from "../../../domain/tokens/use-cases/get-jwks-use-case.js";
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

export class TokensRoute implements HttpRoute {
  constructor(private readonly getJwks: GetJwksUseCase) {}

  register(app: OpenAPIHono): void {
    app.openapi(getJwksOperation, async (c) => {
      const jwks = await this.getJwks.execute();
      return c.json({ keys: [...jwks.keys] }, 200);
    });
  }
}
