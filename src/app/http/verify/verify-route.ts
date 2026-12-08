import { type OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";
import type { RequestDenialReason } from "../../../domain/authz-decisions/request-decision-entity.js";
import type {
  VerifyRequestInput,
  VerifyRequestUseCase,
} from "../../../domain/authz-decisions/use-cases/verify-request-use-case.js";
import type { HttpRoute } from "../http-server.js";
import { problemResponseSchema } from "../problem-schema.js";
import { type VerifyHeaders, VerifyHeadersSchema } from "./verify-schema.js";

const denialDetails: Record<RequestDenialReason, string> = {
  unknown_app: "The requested host is not a registered, enabled app.",
  no_credentials: "The request carries no bearer token or session cookie.",
  invalid_bearer: "The bearer token is not valid for this app.",
  no_live_session: "The session cookie does not name a live session.",
  banned: "The signed-in user is banned.",
  no_role: "The signed-in user holds no role on this app.",
  cross_site_request: "A cross-site unsafe request was refused.",
};

const verifyOperation = createRoute({
  method: "get",
  path: "/verify",
  tags: ["authz-decisions"],
  summary: "Decide whether Traefik forwards a request to an app",
  request: { headers: VerifyHeadersSchema },
  responses: {
    200: {
      description:
        "Allowed; Traefik copies the Authorization header to the upstream request",
      headers: z.object({ Authorization: z.string() }),
    },
    302: {
      description: "No live session on an HTML request; sends it to sign in",
      headers: z.object({ Location: z.url() }),
    },
    401: problemResponseSchema("No valid credentials"),
    403: problemResponseSchema("Unknown app, no role or a refused request"),
    500: problemResponseSchema("Unexpected error"),
  },
});

function originalUrl({
  "x-forwarded-proto": proto,
  "x-forwarded-host": host,
  "x-forwarded-uri": uri,
}: VerifyHeaders): string | undefined {
  if (proto === undefined || host === undefined) {
    return undefined;
  }
  return `${proto}://${host}${uri ?? "/"}`;
}

function toVerifyRequestInput(headers: VerifyHeaders): VerifyRequestInput {
  return {
    host: headers["x-forwarded-host"],
    method: headers["x-forwarded-method"],
    originalUrl: originalUrl(headers),
    acceptHeader: headers.accept,
    authorizationHeader: headers.authorization,
    cookieHeader: headers.cookie,
    originHeader: headers.origin,
    secFetchSiteHeader: headers["sec-fetch-site"],
  };
}

export class VerifyRoute implements HttpRoute {
  constructor(private readonly verifyRequest: VerifyRequestUseCase) {}

  register(app: OpenAPIHono): void {
    app.openapi(verifyOperation, async (c) => {
      const decision = await this.verifyRequest.execute(
        toVerifyRequestInput(c.req.valid("header")),
      );
      switch (decision.outcome) {
        case "pass":
          c.header("Authorization", decision.authorization);
          return c.body(null, 200);
        case "redirect":
          return c.redirect(decision.location, 302);
        case "deny":
          throw new HTTPException(decision.status, {
            message: denialDetails[decision.reason],
          });
      }
    });
  }
}
