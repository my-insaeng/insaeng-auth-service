import type { Principal } from "@insaeng/auth/domain";
import {
  ADMIN_ROLE,
  hasAdminRole,
  isBanActive,
  type Session,
} from "../session-entity.js";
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
    const { current } = await this.repo.findByCookieHeader(cookieHeader);
    if (current === null || !this.isLive(current)) {
      return undefined;
    }
    const { user } = current;
    return {
      kind: "user",
      id: user.id,
      roles: hasAdminRole(user) ? [ADMIN_ROLE] : [],
      email: user.email,
      name: user.name,
    };
  }

  private isLive({ session, user }: Session): boolean {
    const now = this.now();
    return !isBanActive(user, now) && session.expiresAt > now;
  }
}
