import {
  Forbidden,
  type AssertCanUseCase,
  type Principal,
} from "@insaeng/auth/domain";
import { describe, expect, it, vi } from "vitest";
import type { Action } from "../../../../src/domain/authz/authz-entity.js";
import {
  NotFound,
  type Note,
  type NoteResource,
} from "../../../../src/domain/notes/note-entity.js";
import { GetNoteUseCaseImpl } from "../../../../src/domain/notes/use-cases/get-note-use-case.js";
import { RemoveNoteUseCaseImpl } from "../../../../src/domain/notes/use-cases/remove-note-use-case.js";
import { aNote, FakeNotesRepo } from "../../../support/notes/fake-repo.js";

type AssertNoteAccess = AssertCanUseCase<Action, NoteResource>["execute"];

const alice: Principal = { kind: "user", id: "alice", roles: [] };

function buildRemoveNote(...seed: Note[]) {
  const repo = new FakeNotesRepo(...seed);
  const assertCan = {
    execute: vi.fn<AssertNoteAccess>(() => Promise.resolve()),
  };
  const removeNote = new RemoveNoteUseCaseImpl(
    repo,
    new GetNoteUseCaseImpl(repo, assertCan),
    assertCan,
  );
  return { repo, assertCan, removeNote };
}

describe("RemoveNoteUseCaseImpl", () => {
  it("deletes a note the caller may delete", async () => {
    const note = aNote({ ownerId: "bob" });
    const { repo, assertCan, removeNote } = buildRemoveNote(note);

    await removeNote.execute({ id: note.id, caller: alice });

    expect(repo.notes.has(note.id)).toBe(false);
    expect(assertCan.execute).toHaveBeenLastCalledWith({
      principal: alice,
      action: "notes:delete",
      resource: {
        type: "Note",
        id: note.id,
        owner: { type: "User", id: "bob" },
      },
    });
  });

  it("keeps the note when the caller may not delete it", async () => {
    const note = aNote();
    const { repo, assertCan, removeNote } = buildRemoveNote(note);
    assertCan.execute.mockImplementation(({ action }) =>
      action === "notes:delete"
        ? Promise.reject(new Forbidden(action))
        : Promise.resolve(),
    );

    await expect(
      removeNote.execute({ id: note.id, caller: alice }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(repo.notes.has(note.id)).toBe(true);
  });

  it("throws NotFound for a missing note", async () => {
    const { removeNote } = buildRemoveNote();

    await expect(
      removeNote.execute({ id: "missing", caller: alice }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
