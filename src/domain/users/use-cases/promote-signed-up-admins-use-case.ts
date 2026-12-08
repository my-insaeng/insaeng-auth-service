import { normalizeEmail } from "../user-entity.js";
import type { UsersRepo } from "../users-repo.js";
import type { BootstrapAdminsUseCase } from "./bootstrap-admins-use-case.js";

export interface PromoteSignedUpAdminsInput {
  adminEmails: readonly string[];
}

export interface PromoteSignedUpAdminsOutput {
  processed: number;
  promoted: string[];
}

export interface PromoteSignedUpAdminsUseCase {
  execute(
    input: PromoteSignedUpAdminsInput,
  ): Promise<PromoteSignedUpAdminsOutput>;
}

export class PromoteSignedUpAdminsUseCaseImpl implements PromoteSignedUpAdminsUseCase {
  constructor(
    private readonly repo: UsersRepo,
    private readonly bootstrapAdmins: BootstrapAdminsUseCase,
  ) {}

  async execute({
    adminEmails,
  }: PromoteSignedUpAdminsInput): Promise<PromoteSignedUpAdminsOutput> {
    const listedEmails = new Set(adminEmails.map(normalizeEmail));
    const created = await this.repo.listUnprocessedCreated();
    const promoted: string[] = [];
    for (const event of created) {
      const email = normalizeEmail(event.email);
      if (listedEmails.has(email)) {
        const result = await this.bootstrapAdmins.execute({ emails: [email] });
        promoted.push(...result.promoted);
      }
      await this.repo.markCreatedProcessed(event.id);
    }
    return { processed: created.length, promoted };
  }
}
