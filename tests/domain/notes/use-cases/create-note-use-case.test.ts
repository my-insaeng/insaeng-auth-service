import {
  Forbidden,
  type AssertCanUseCase,
  type Principal,
} from "@insaeng/auth/domain";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { Action } from "../../../../src/domain/authz/authz-entity.js";
import {
  Invalid,
  TITLE_MAX_LENGTH,
  type NoteResource,
} from "../../../../src/domain/notes/note-entity.js";
import {
  CreateNoteUseCaseImpl,
  type CreateNoteInput,
} from "../../../../src/domain/notes/use-cases/create-note-use-case.js";
import { FakeNotesRepo } from "../../../support/notes/fake-repo.js";

type AssertNoteAccess = AssertCanUseCase<Action, NoteResource>["execute"];

const now = new Date("2026-01-01T00:00:00.000Z");
const alice: Principal = { kind: "user", id: "alice", roles: ["editor"] };

describe("CreateNoteUseCaseImpl", () => {
  let repo: FakeNotesRepo;
  let createNote: CreateNoteUseCaseImpl;
  let assertCan: { execute: Mock<AssertNoteAccess> };

  function create(input: Partial<CreateNoteInput> = {}) {
    return createNote.execute({
      caller: alice,
      title: "Groceries",
      body: "milk, eggs",
      ...input,
    });
  }

  beforeEach(() => {
    repo = new FakeNotesRepo();
    assertCan = { execute: vi.fn<AssertNoteAccess>(() => Promise.resolve()) };
    createNote = new CreateNoteUseCaseImpl(
      repo,
      { now: () => now },
      { next: () => "note-1" },
      assertCan,
    );
  });

  it("asks whether the caller may create a note they own", async () => {
    await create();

    expect(assertCan.execute).toHaveBeenCalledExactlyOnceWith({
      principal: alice,
      action: "notes:create",
      resource: { type: "Note", owner: { type: "User", id: "alice" } },
    });
  });

  it("stores nothing when the caller may not create notes", async () => {
    assertCan.execute.mockRejectedValue(new Forbidden("notes:create"));

    await expect(create()).rejects.toBeInstanceOf(Forbidden);
    expect(repo.notes.size).toBe(0);
  });

  it("stores a note owned by the caller with the injected id and timestamp", async () => {
    const note = await create();

    expect(note).toEqual({
      id: "note-1",
      ownerId: "alice",
      title: "Groceries",
      body: "milk, eggs",
      createdAt: now,
    });
    expect(repo.notes.get("note-1")).toEqual(note);
  });

  it("trims the title", async () => {
    const note = await create({ title: "  Groceries \n" });

    expect(note.title).toBe("Groceries");
  });

  it("accepts a title of exactly the maximum length", async () => {
    const title = "a".repeat(TITLE_MAX_LENGTH);

    const note = await create({ title });

    expect(note.title).toBe(title);
  });

  it("counts title length in code points, not UTF-16 units", async () => {
    const title = "😀".repeat(TITLE_MAX_LENGTH);

    const note = await create({ title });

    expect(note.title).toBe(title);
  });

  it.each([
    ["an empty", ""],
    ["a whitespace-only", "   \t\n"],
    ["a too-long", "a".repeat(TITLE_MAX_LENGTH + 1)],
  ])("rejects %s title with Invalid", async (_label, title) => {
    await expect(create({ title })).rejects.toBeInstanceOf(Invalid);
    expect(repo.notes.size).toBe(0);
  });
});
