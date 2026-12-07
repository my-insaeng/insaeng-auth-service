import { z } from "@hono/zod-openapi";

const problemContentType = "application/problem+json";

export const ProblemSchema = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string(),
    instance: z.string(),
    errors: z
      .array(z.object({ path: z.string(), message: z.string() }))
      .optional(),
  })
  .openapi("Problem");

export type Problem = z.infer<typeof ProblemSchema>;

export function problemResponseSchema(description: string) {
  return {
    description,
    content: { [problemContentType]: { schema: ProblemSchema } },
  };
}
