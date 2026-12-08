import { isBanActive } from "../../sessions/session-entity.js";
import type { SessionsRepo } from "../../sessions/sessions-repo.js";
import type { IssuedAccessToken } from "../token-entity.js";
import type { TokensRepo } from "../tokens-repo.js";

export interface IssueAccessTokenUseCase {
  execute(
    cookieHeader: string | undefined,
  ): Promise<IssuedAccessToken | undefined>;
}

export class IssueAccessTokenUseCaseImpl implements IssueAccessTokenUseCase {
  constructor(
    private readonly sessions: SessionsRepo,
    private readonly tokens: TokensRepo,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    cookieHeader: string | undefined,
  ): Promise<IssuedAccessToken | undefined> {
    const { current, setCookies } =
      await this.sessions.findByCookieHeader(cookieHeader);
    if (
      cookieHeader === undefined ||
      current === null ||
      isBanActive(current.user, this.now())
    ) {
      return undefined;
    }
    const token = await this.tokens.issueForCookieHeader(cookieHeader);
    return token === undefined ? undefined : { token, setCookies };
  }
}
