import { z } from "@hono/zod-openapi";

const SubjectKindSchema = z.enum(["user", "client"]);

export const GrantSchema = z
  .object({
    subject: z.object({
      kind: SubjectKindSchema,
      id: z.string().min(1).openapi({ example: "user-1" }),
    }),
    app: z.string().min(1).openapi({ example: "home" }),
    role: z.string().min(1).openapi({ example: "viewer" }),
  })
  .openapi("Grant");

export const GrantListSchema = z
  .object({ grants: z.array(GrantSchema) })
  .openapi("GrantList");

const subjectKindQuery = SubjectKindSchema.openapi({
  param: { name: "subjectKind", in: "query" },
  example: "user",
});

const subjectIdQuery = z
  .string()
  .min(1)
  .openapi({ param: { name: "subjectId", in: "query" }, example: "user-1" });

const appQuery = z
  .string()
  .min(1)
  .openapi({ param: { name: "app", in: "query" }, example: "home" });

export const ListGrantsQuerySchema = z
  .object({
    app: appQuery.optional(),
    subjectKind: subjectKindQuery.optional(),
    subjectId: subjectIdQuery.optional(),
  })
  .refine(
    ({ subjectKind, subjectId }) =>
      (subjectKind === undefined) === (subjectId === undefined),
    {
      error: "subjectKind and subjectId go together",
      path: ["subjectId"],
    },
  );

export const RevokeGrantQuerySchema = z.object({
  subjectKind: subjectKindQuery,
  subjectId: subjectIdQuery,
  app: appQuery,
  role: z
    .string()
    .min(1)
    .openapi({ param: { name: "role", in: "query" }, example: "viewer" }),
});
