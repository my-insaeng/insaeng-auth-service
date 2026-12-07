import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import type { Action } from "../../authz/authz-entity.js";
import { noteResource, type Note, type NoteResource } from "../note-entity.js";
import type { NotesRepo } from "../notes-repo.js";

export interface ListNotesInput {
  caller: Principal;
}

export interface ListNotesUseCase {
  execute(input: ListNotesInput): Promise<Note[]>;
}

export class ListNotesUseCaseImpl implements ListNotesUseCase {
  constructor(
    private readonly repo: NotesRepo,
    private readonly assertCan: AssertCanUseCase<Action, NoteResource>,
  ) {}

  async execute({ caller }: ListNotesInput): Promise<Note[]> {
    await this.assertCan.execute({
      principal: caller,
      action: "notes:list",
      resource: noteResource(caller.id),
    });
    return this.repo.listByOwner(caller.id);
  }
}
