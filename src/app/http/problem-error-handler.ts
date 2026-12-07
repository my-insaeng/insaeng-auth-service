import { STATUS_CODES } from "node:http";
import type { Hook } from "@hono/zod-openapi";
import type { Context, Env, ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Problem } from "./problem-schema.js";

const problemContentType = "application/problem+json";

export interface ProblemInput {
  status: ContentfulStatusCode;
  detail: string;
  errors?: Problem["errors"];
}

function problem(c: Context, input: ProblemInput): Response {
  const body: Problem = {
    type: "about:blank",
    title: STATUS_CODES[input.status] ?? "Error",
    status: input.status,
    detail: input.detail,
    instance: c.req.path,
    ...(input.errors === undefined ? {} : { errors: input.errors }),
  };
  return c.body(JSON.stringify(body), input.status, {
    "Content-Type": problemContentType,
  });
}

export function createProblemErrorHandler(
  toProblem: (error: Error) => ProblemInput | undefined,
): ErrorHandler {
  return (error, c) => {
    const input = toProblem(error);
    if (input === undefined) {
      throw error;
    }
    return problem(c, input);
  };
}

export function problemErrorHandler(error: Error, c: Context): Response {
  if (error instanceof HTTPException && error.status < 500) {
    return problem(c, { status: error.status, detail: error.message });
  }
  return problem(c, {
    status: 500,
    detail: "An unexpected error occurred.",
  });
}

export function validationErrorHandler<E extends Env>(
  result: Parameters<Hook<unknown, E, string, unknown>>[0],
  c: Context<E>,
): Response | undefined {
  if (result.success) {
    return undefined;
  }
  return problem(c, {
    status: 400,
    detail: `Invalid request ${result.target}`,
    errors: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  });
}
