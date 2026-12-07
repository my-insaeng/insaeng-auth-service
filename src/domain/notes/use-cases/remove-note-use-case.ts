import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import type { Action } from "../../authz/authz-entity.js";
import { noteResource, type NoteResource } from "../note-entity.js";
import type { NotesRepo } from "../notes-repo.js";
import type { GetNoteUseCase } from "./get-note-use-case.js";

export interface RemoveNoteInput {
  id: string;
  caller: Principal;
}

export interface RemoveNoteUseCase {
  execute(input: RemoveNoteInput): Promise<void>;
}

export class RemoveNoteUseCaseImpl implements RemoveNoteUseCase {
  constructor(
    private readonly repo: NotesRepo,
    private readonly getNote: GetNoteUseCase,
    private readonly assertCan: AssertCanUseCase<Action, NoteResource>,
  ) {}

  async execute({ id, caller }: RemoveNoteInput): Promise<void> {
    const note = await this.getNote.execute({ id, caller });
    await this.assertCan.execute({
      principal: caller,
      action: "notes:delete",
      resource: noteResource(note.ownerId, note.id),
    });
    await this.repo.delete(id);
  }
}
