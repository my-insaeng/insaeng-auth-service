import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import type { DiscoveryDocument } from "../../../domain/auth-endpoints/auth-endpoint-entity.js";
import type { GetDiscoveryMetadataUseCase } from "../../../domain/auth-endpoints/use-cases/get-discovery-metadata-use-case.js";
import type { HttpRoute } from "../http-server.js";
import { problemResponseSchema } from "../problem-schema.js";

const DiscoveryMetadataSchema = z
  .record(z.string(), z.unknown())
  .openapi("DiscoveryMetadata");

const discoveryDocuments: readonly {
  document: DiscoveryDocument;
  summary: string;
}[] = [
  {
    document: "oauth-authorization-server",
    summary: "Get the OAuth authorization server metadata",
  },
  {
    document: "openid-configuration",
    summary: "Get the OpenID provider configuration",
  },
];

function discoveryOperation(document: DiscoveryDocument, summary: string) {
  return createRoute({
    method: "get",
    path: `/.well-known/${document}`,
    tags: ["auth-endpoints"],
    summary,
    responses: {
      200: {
        description:
          "The provider's metadata, advertising only the endpoints this service serves",
        content: { "application/json": { schema: DiscoveryMetadataSchema } },
      },
      500: problemResponseSchema("Unexpected error"),
    },
  });
}

export class WellKnownRoute implements HttpRoute {
  constructor(
    private readonly getDiscoveryMetadata: GetDiscoveryMetadataUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    for (const { document, summary } of discoveryDocuments) {
      app.openapi(discoveryOperation(document, summary), async (c) => {
        const metadata = await this.getDiscoveryMetadata.execute({
          document,
          request: c.req.raw,
        });
        return c.json(metadata, 200);
      });
    }
  }
}
