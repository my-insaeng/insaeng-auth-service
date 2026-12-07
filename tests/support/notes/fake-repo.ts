import type { Note } from "../../../src/domain/notes/note-entity.js";
import type { NotesRepo } from "../../../src/domain/notes/notes-repo.js";

function newestFirst(a: Note, b: Note): number {
  const byTime = b.createdAt.getTime() - a.createdAt.getTime();
  if (byTime !== 0) {
    return byTime;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? 1 : -1;
}

export function aNote(overrides: Partial<Note> = {}): Note {
  return {
    id: "note-1",
    ownerId: "alice",
    title: "Groceries",
    body: "milk, eggs",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

export class FakeNotesRepo implements NotesRepo {
  readonly notes = new Map<string, Note>();

  constructor(...seed: Note[]) {
    for (const note of seed) {
      this.notes.set(note.id, note);
    }
  }

  insert(note: Note): Promise<void> {
    if (this.notes.has(note.id)) {
      return Promise.reject(new Error(`Duplicate note id ${note.id}`));
    }
    this.notes.set(note.id, note);
    return Promise.resolve();
  }

  listByOwner(ownerId: string): Promise<Note[]> {
    const owned = [...this.notes.values()]
      .filter((note) => note.ownerId === ownerId)
      .sort(newestFirst);
    return Promise.resolve(owned);
  }

  getById(id: string): Promise<Note | undefined> {
    return Promise.resolve(this.notes.get(id));
  }

  delete(id: string): Promise<void> {
    this.notes.delete(id);
    return Promise.resolve();
  }
}
