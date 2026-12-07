import { z } from "@hono/zod-openapi";

export const NoteIdParamsSchema = z.object({
  id: z.string().openapi({
    param: { name: "id", in: "path" },
    example: "0b9e6f2c-5d1a-4f5e-9a51-3c7f2a8d4e10",
  }),
});

export const NoteSchema = z
  .object({
    id: z.string(),
    ownerId: z.string(),
    title: z.string(),
    body: z.string(),
    createdAt: z.iso.datetime(),
  })
  .openapi("Note");

export type NoteResponse = z.infer<typeof NoteSchema>;

export const NoteListSchema = z
  .object({ notes: z.array(NoteSchema) })
  .openapi("NoteList");

export const CreateNoteBodySchema = z
  .object({
    title: z.string().openapi({ example: "Groceries" }),
    body: z.string().openapi({ example: "milk, eggs" }),
  })
  .openapi("CreateNote");
