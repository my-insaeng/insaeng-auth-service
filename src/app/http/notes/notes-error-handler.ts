import { Invalid, NotFound } from "../../../domain/notes/note-entity.js";
import { createProblemErrorHandler } from "../problem-error-handler.js";

export const notesErrorHandler = createProblemErrorHandler((error) => {
  if (error instanceof Invalid) {
    return {
      status: 400,
      detail: error.message,
      errors: [{ path: error.field, message: error.message }],
    };
  }
  if (error instanceof NotFound) {
    return { status: 404, detail: error.message };
  }
  return undefined;
});
