import { normalizeEmail } from "../user-entity.js";
import type { UsersRepo } from "../users-repo.js";

export interface BootstrapAdminsInput {
  emails: readonly string[];
}

export interface BootstrapAdminsOutput {
  promoted: string[];
}

export interface BootstrapAdminsUseCase {
  execute(input: BootstrapAdminsInput): Promise<BootstrapAdminsOutput>;
}

export class BootstrapAdminsUseCaseImpl implements BootstrapAdminsUseCase {
  constructor(private readonly repo: UsersRepo) {}

  async execute({
    emails,
  }: BootstrapAdminsInput): Promise<BootstrapAdminsOutput> {
    const uniqueEmails = new Set(
      emails.map(normalizeEmail).filter((email) => email !== ""),
    );
    const promoted: string[] = [];
    for (const email of uniqueEmails) {
      const user = await this.repo.findByEmail(email);
      if (user === undefined || !user.emailVerified || user.role === "admin") {
        continue;
      }
      await this.repo.setRole(user.id, "admin");
      promoted.push(email);
    }
    return { promoted };
  }
}
