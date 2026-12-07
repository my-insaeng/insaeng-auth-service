import type { Note } from "./note-entity.js";

export interface NotesRepo {
  insert(note: Note): Promise<void>;
  listByOwner(ownerId: string): Promise<Note[]>;
  getById(id: string): Promise<Note | undefined>;
  delete(id: string): Promise<void>;
}
