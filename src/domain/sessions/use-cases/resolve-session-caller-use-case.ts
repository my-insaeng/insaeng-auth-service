import type { Principal } from "@insaeng/auth/domain";
import {
  ADMIN_ROLE,
  hasAdminRole,
  sessionStanding,
  type Session,
} from "../session-entity.js";
import type { SessionsRepo } from "../sessions-repo.js";

export interface ResolvedSessionCaller {
  readonly caller: Principal | undefined;
  readonly setCookies: readonly string[];
}

export interface ResolveSessionCallerUseCase {
  execute(cookieHeader: string | undefined): Promise<ResolvedSessionCaller>;
}

export class ResolveSessionCallerUseCaseImpl implements ResolveSessionCallerUseCase {
  constructor(
    private readonly repo: SessionsRepo,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    cookieHeader: string | undefined,
  ): Promise<ResolvedSessionCaller> {
    const { current, setCookies } =
      await this.repo.findByCookieHeader(cookieHeader);
    return { caller: this.liveCaller(current), setCookies };
  }

  private liveCaller(current: Session | null): Principal | undefined {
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

  private isLive(current: Session): boolean {
    return sessionStanding(current, this.now()) === "live";
  }
}
