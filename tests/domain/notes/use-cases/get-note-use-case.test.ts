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
import { aNote, FakeNotesRepo } from "../../../support/notes/fake-repo.js";

type AssertNoteAccess = AssertCanUseCase<Action, NoteResource>["execute"];

const bob: Principal = { kind: "user", id: "bob", roles: ["viewer"] };

function buildGetNote(...seed: Note[]) {
  const assertCan = {
    execute: vi.fn<AssertNoteAccess>(() => Promise.resolve()),
  };
  const getNote = new GetNoteUseCaseImpl(new FakeNotesRepo(...seed), assertCan);
  return { assertCan, getNote };
}

describe("GetNoteUseCaseImpl", () => {
  it("returns an existing note the caller may read", async () => {
    const note = aNote({ ownerId: "alice" });
    const { assertCan, getNote } = buildGetNote(note);

    await expect(
      getNote.execute({ id: note.id, caller: bob }),
    ).resolves.toEqual(note);
    expect(assertCan.execute).toHaveBeenCalledExactlyOnceWith({
      principal: bob,
      action: "notes:read",
      resource: {
        type: "Note",
        id: note.id,
        owner: { type: "User", id: "alice" },
      },
    });
  });

  it("rethrows Forbidden when the caller may not read the note", async () => {
    const note = aNote();
    const { assertCan, getNote } = buildGetNote(note);
    assertCan.execute.mockRejectedValue(new Forbidden("notes:read"));

    await expect(
      getNote.execute({ id: note.id, caller: bob }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("throws NotFound for a missing note", async () => {
    const { getNote } = buildGetNote();

    await expect(
      getNote.execute({ id: "missing", caller: bob }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
