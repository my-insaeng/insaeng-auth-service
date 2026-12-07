import type { Note as NoteAttributes } from "../authz/authz-entity.js";

export interface Note {
  readonly id: string;
  readonly ownerId: string;
  readonly title: string;
  readonly body: string;
  readonly createdAt: Date;
}

export type NoteResource = { type: "Note"; id?: string } & Pick<
  NoteAttributes,
  keyof NoteAttributes
>;

export const TITLE_MIN_LENGTH = 1;
export const TITLE_MAX_LENGTH = 200;

export class NotFound extends Error {
  override readonly name = "NotFound";

  constructor(readonly noteId: string) {
    super(`Note ${noteId} not found`);
  }
}

export class Invalid extends Error {
  override readonly name = "Invalid";

  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

export function normalizeTitle(title: string): string {
  const trimmed = title.trim();
  const length = Array.from(trimmed).length;
  if (length < TITLE_MIN_LENGTH || length > TITLE_MAX_LENGTH) {
    throw new Invalid(
      "title",
      `Title must be ${String(TITLE_MIN_LENGTH)} to ${String(TITLE_MAX_LENGTH)} characters after trimming`,
    );
  }
  return trimmed;
}

export function noteResource(ownerId: string, id?: string): NoteResource {
  const owner = { type: "User" as const, id: ownerId };
  return id === undefined
    ? { type: "Note", owner }
    : { type: "Note", id, owner };
}
