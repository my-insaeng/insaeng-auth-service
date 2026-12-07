import {
  Forbidden,
  type AssertCanUseCase,
  type Principal,
} from "@insaeng/auth/domain";
import { describe, expect, it, vi } from "vitest";
import type { Action } from "../../../../src/domain/authz/authz-entity.js";
import type { NoteResource } from "../../../../src/domain/notes/note-entity.js";
import { ListNotesUseCaseImpl } from "../../../../src/domain/notes/use-cases/list-notes-use-case.js";
import { aNote, FakeNotesRepo } from "../../../support/notes/fake-repo.js";

type AssertNoteAccess = AssertCanUseCase<Action, NoteResource>["execute"];

const alice: Principal = { kind: "user", id: "alice", roles: ["viewer"] };

function allowAll() {
  return { execute: vi.fn<AssertNoteAccess>(() => Promise.resolve()) };
}

describe("ListNotesUseCaseImpl", () => {
  it("returns only the caller's notes, newest first", async () => {
    const older = aNote({
      id: "note-1",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    const theirs = aNote({ id: "note-2", ownerId: "bob" });
    const newer = aNote({
      id: "note-3",
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
    });
    const repo = new FakeNotesRepo(older, theirs, newer);

    const assertCan = allowAll();

    await expect(
      new ListNotesUseCaseImpl(repo, assertCan).execute({ caller: alice }),
    ).resolves.toEqual([newer, older]);
    expect(assertCan.execute).toHaveBeenCalledExactlyOnceWith({
      principal: alice,
      action: "notes:list",
      resource: { type: "Note", owner: { type: "User", id: "alice" } },
    });
  });

  it("returns an empty list for a caller with no notes", async () => {
    const repo = new FakeNotesRepo(aNote({ ownerId: "bob" }));

    await expect(
      new ListNotesUseCaseImpl(repo, allowAll()).execute({ caller: alice }),
    ).resolves.toEqual([]);
  });

  it("rethrows Forbidden when the caller may not list notes", async () => {
    const assertCan = allowAll();
    assertCan.execute.mockRejectedValue(new Forbidden("notes:list"));

    await expect(
      new ListNotesUseCaseImpl(new FakeNotesRepo(), assertCan).execute({
        caller: alice,
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
