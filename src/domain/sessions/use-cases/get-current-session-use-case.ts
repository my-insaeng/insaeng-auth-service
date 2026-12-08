import { type SessionLookup, isBanActive } from "../session-entity.js";
import type { SessionsRepo } from "../sessions-repo.js";

export interface GetCurrentSessionUseCase {
  execute(cookieHeader: string | undefined): Promise<SessionLookup>;
}

export class GetCurrentSessionUseCaseImpl implements GetCurrentSessionUseCase {
  constructor(
    private readonly repo: SessionsRepo,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(cookieHeader: string | undefined): Promise<SessionLookup> {
    const lookup = await this.repo.findByCookieHeader(cookieHeader);
    if (
      lookup.current === null ||
      !isBanActive(lookup.current.user, this.now())
    ) {
      return lookup;
    }
    return { current: null, setCookies: lookup.setCookies };
  }
}
