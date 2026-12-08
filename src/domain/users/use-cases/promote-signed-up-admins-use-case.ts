import { normalizeEmail } from "../user-entity.js";
import type { UsersRepo } from "../users-repo.js";
import type { BootstrapAdminsUseCase } from "./bootstrap-admins-use-case.js";

export interface PromoteSignedUpAdminsInput {
  adminEmails: readonly string[];
  signal: AbortSignal;
}

export interface PromoteSignedUpAdminsUseCase {
  execute(input: PromoteSignedUpAdminsInput): AsyncIterable<string>;
}

export class PromoteSignedUpAdminsUseCaseImpl implements PromoteSignedUpAdminsUseCase {
  constructor(
    private readonly repo: UsersRepo,
    private readonly bootstrapAdmins: BootstrapAdminsUseCase,
  ) {}

  async *execute({
    adminEmails,
    signal,
  }: PromoteSignedUpAdminsInput): AsyncIterable<string> {
    const listedEmails = new Set(adminEmails.map(normalizeEmail));
    for await (const user of this.repo.created(signal)) {
      if (!listedEmails.has(normalizeEmail(user.email))) {
        continue;
      }
      const { promoted } = await this.bootstrapAdmins.execute({
        emails: [user.email],
      });
      yield* promoted;
    }
  }
}
