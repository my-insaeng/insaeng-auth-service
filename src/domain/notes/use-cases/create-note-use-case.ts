import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import type { Action } from "../../authz/authz-entity.js";
import {
  normalizeTitle,
  noteResource,
  type Note,
  type NoteResource,
} from "../note-entity.js";
import type { NotesRepo } from "../notes-repo.js";

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  next(): string;
}

export interface CreateNoteInput {
  caller: Principal;
  title: string;
  body: string;
}

export interface CreateNoteUseCase {
  execute(input: CreateNoteInput): Promise<Note>;
}

export class CreateNoteUseCaseImpl implements CreateNoteUseCase {
  constructor(
    private readonly repo: NotesRepo,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly assertCan: AssertCanUseCase<Action, NoteResource>,
  ) {}

  async execute({ caller, title, body }: CreateNoteInput): Promise<Note> {
    await this.assertCan.execute({
      principal: caller,
      action: "notes:create",
      resource: noteResource(caller.id),
    });
    const note: Note = {
      id: this.ids.next(),
      ownerId: caller.id,
      title: normalizeTitle(title),
      body,
      createdAt: this.clock.now(),
    };
    await this.repo.insert(note);
    return note;
  }
}
