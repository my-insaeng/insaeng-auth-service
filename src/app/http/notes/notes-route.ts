import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { AuthEnv } from "@insaeng/auth/hono";
import type { Note } from "../../../domain/notes/note-entity.js";
import type { CreateNoteUseCase } from "../../../domain/notes/use-cases/create-note-use-case.js";
import type { GetNoteUseCase } from "../../../domain/notes/use-cases/get-note-use-case.js";
import type { ListNotesUseCase } from "../../../domain/notes/use-cases/list-notes-use-case.js";
import type { RemoveNoteUseCase } from "../../../domain/notes/use-cases/remove-note-use-case.js";
import type { HttpRoute } from "../http-server.js";
import {
  permissionSecuritySchema,
  unauthenticatedResponseSchema,
} from "../auth-schema.js";
import { validationErrorHandler } from "../problem-error-handler.js";
import { problemResponseSchema } from "../problem-schema.js";
import { notesErrorHandler } from "./notes-error-handler.js";
import {
  CreateNoteBodySchema,
  NoteIdParamsSchema,
  NoteListSchema,
  NoteSchema,
  type NoteResponse,
} from "./notes-schema.js";

export interface NotesUseCases {
  create: CreateNoteUseCase;
  list: ListNotesUseCase;
  get: GetNoteUseCase;
  remove: RemoveNoteUseCase;
}

const unexpected = problemResponseSchema("Unexpected error");
const forbidden = problemResponseSchema("The policies deny the caller");

function toNoteResponse(note: Note): NoteResponse {
  return {
    id: note.id,
    ownerId: note.ownerId,
    title: note.title,
    body: note.body,
    createdAt: note.createdAt.toISOString(),
  };
}

const createNoteOperation = createRoute({
  method: "post",
  path: "/notes",
  tags: ["notes"],
  summary: "Create a note owned by the caller",
  security: permissionSecuritySchema("notes:create"),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: CreateNoteBodySchema } },
    },
  },
  responses: {
    201: {
      description: "The created note",
      content: { "application/json": { schema: NoteSchema } },
    },
    400: problemResponseSchema("Invalid note"),
    401: unauthenticatedResponseSchema,
    403: forbidden,
    500: unexpected,
  },
});

const listNotesOperation = createRoute({
  method: "get",
  path: "/notes",
  tags: ["notes"],
  summary: "List the caller's notes, newest first",
  security: permissionSecuritySchema("notes:list"),
  responses: {
    200: {
      description: "The caller's notes",
      content: { "application/json": { schema: NoteListSchema } },
    },
    401: unauthenticatedResponseSchema,
    403: forbidden,
    500: unexpected,
  },
});

const getNoteOperation = createRoute({
  method: "get",
  path: "/notes/{id}",
  tags: ["notes"],
  summary: "Get a note by id",
  security: permissionSecuritySchema("notes:read"),
  request: { params: NoteIdParamsSchema },
  responses: {
    200: {
      description: "The note",
      content: { "application/json": { schema: NoteSchema } },
    },
    401: unauthenticatedResponseSchema,
    403: forbidden,
    404: problemResponseSchema("Note not found"),
    500: unexpected,
  },
});

const removeNoteOperation = createRoute({
  method: "delete",
  path: "/notes/{id}",
  tags: ["notes"],
  summary: "Delete a note owned by the caller",
  security: permissionSecuritySchema("notes:delete"),
  request: { params: NoteIdParamsSchema },
  responses: {
    204: { description: "The note was deleted" },
    401: unauthenticatedResponseSchema,
    403: forbidden,
    404: problemResponseSchema("Note not found"),
    500: unexpected,
  },
});

export class NotesRoute implements HttpRoute {
  constructor(private readonly notes: NotesUseCases) {}

  register(app: OpenAPIHono): void {
    const routes = new OpenAPIHono<AuthEnv>({
      defaultHook: validationErrorHandler,
    });

    routes.onError(notesErrorHandler);

    routes.openapi(createNoteOperation, async (c) => {
      const note = await this.notes.create.execute({
        caller: c.get("principal"),
        ...c.req.valid("json"),
      });
      return c.json(toNoteResponse(note), 201);
    });

    routes.openapi(listNotesOperation, async (c) => {
      const owned = await this.notes.list.execute({
        caller: c.get("principal"),
      });
      return c.json({ notes: owned.map(toNoteResponse) }, 200);
    });

    routes.openapi(getNoteOperation, async (c) => {
      const note = await this.notes.get.execute({
        id: c.req.valid("param").id,
        caller: c.get("principal"),
      });
      return c.json(toNoteResponse(note), 200);
    });

    routes.openapi(removeNoteOperation, async (c) => {
      await this.notes.remove.execute({
        id: c.req.valid("param").id,
        caller: c.get("principal"),
      });
      return c.body(null, 204);
    });

    app.route("/", routes);
  }
}
