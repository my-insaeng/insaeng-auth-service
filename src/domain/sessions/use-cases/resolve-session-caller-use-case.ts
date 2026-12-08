import type { Principal } from "@insaeng/auth/domain";
import { ADMIN_ROLE, type Session } from "../session-entity.js";
import type { SessionsRepo } from "../sessions-repo.js";

export interface ResolveSessionCallerUseCase {
  execute(cookieHeader: string | undefined): Promise<Principal | undefined>;
}

export class ResolveSessionCallerUseCaseImpl implements ResolveSessionCallerUseCase {
  constructor(
    private readonly repo: SessionsRepo,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    cookieHeader: string | undefined,
  ): Promise<Principal | undefined> {
    const session = await this.repo.findByCookieHeader(cookieHeader);
    if (session === undefined || !this.isLive(session)) {
      return undefined;
    }
    return {
      kind: "user",
      id: session.userId,
      roles: session.isAdmin ? [ADMIN_ROLE] : [],
      email: session.email,
      name: session.name,
    };
  }

  private isLive(session: Session): boolean {
    return !session.isBanned && session.expiresAt > this.now();
  }
}
