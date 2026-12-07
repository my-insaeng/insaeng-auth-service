import { beforeEach, describe, expect, it } from "vitest";
import { TITLE_MAX_LENGTH } from "../../../src/domain/notes/note-entity.js";
import type { NotesRepo } from "../../../src/domain/notes/notes-repo.js";
import { aNote } from "./fake-repo.js";

export function describeNotesRepoContract(
  name: string,
  makeRepo: () => Promise<NotesRepo>,
): void {
  describe(`${name} NotesRepo contract`, () => {
    let repo: NotesRepo;

    beforeEach(async () => {
      repo = await makeRepo();
    });

    it("returns an inserted note by id", async () => {
      const note = aNote();

      await repo.insert(note);

      await expect(repo.getById(note.id)).resolves.toEqual(note);
    });

    it("returns undefined for a missing id", async () => {
      await expect(repo.getById("missing")).resolves.toBeUndefined();
    });

    it("keeps millisecond precision of createdAt", async () => {
      const note = aNote({ createdAt: new Date("2026-03-04T05:06:07.089Z") });

      await repo.insert(note);

      await expect(repo.getById(note.id)).resolves.toEqual(note);
    });

    it("stores a title of the maximum length in code points", async () => {
      const note = aNote({ title: "😀".repeat(TITLE_MAX_LENGTH) });

      await repo.insert(note);

      await expect(repo.getById(note.id)).resolves.toEqual(note);
    });

    it("rejects a duplicate id and keeps the original note", async () => {
      const original = aNote({ id: "note-1", title: "Original" });
      await repo.insert(original);

      await expect(
        repo.insert(aNote({ id: "note-1", title: "Duplicate" })),
      ).rejects.toThrow();
      await expect(repo.getById("note-1")).resolves.toEqual(original);
    });

    it("lists only the owner's notes, newest first", async () => {
      const older = aNote({
        id: "note-1",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      });
      const theirs = aNote({ id: "note-2", ownerId: "bob" });
      const newer = aNote({
        id: "note-3",
        createdAt: new Date("2026-01-02T00:00:00.000Z"),
      });
      for (const note of [older, theirs, newer]) {
        await repo.insert(note);
      }

      await expect(repo.listByOwner("alice")).resolves.toEqual([newer, older]);
    });

    it("breaks createdAt ties by id, highest first in code unit order", async () => {
      const ids = ["note-B", "note-10", "note-a", "note-2"];
      for (const id of ids) {
        await repo.insert(aNote({ id }));
      }

      const listed = await repo.listByOwner("alice");

      expect(listed.map((note) => note.id)).toEqual([
        "note-a",
        "note-B",
        "note-2",
        "note-10",
      ]);
    });

    it("lists nothing for an owner with no notes", async () => {
      await repo.insert(aNote());

      await expect(repo.listByOwner("nobody")).resolves.toEqual([]);
    });

    it("deletes a note by id and leaves the others", async () => {
      const kept = aNote({ id: "note-1" });
      const removed = aNote({ id: "note-2" });
      await repo.insert(kept);
      await repo.insert(removed);

      await repo.delete(removed.id);

      await expect(repo.getById(removed.id)).resolves.toBeUndefined();
      await expect(repo.listByOwner("alice")).resolves.toEqual([kept]);
    });

    it("does nothing when deleting a missing id", async () => {
      const note = aNote();
      await repo.insert(note);

      await expect(repo.delete("missing")).resolves.toBeUndefined();
      await expect(repo.listByOwner("alice")).resolves.toEqual([note]);
    });
  });
}
