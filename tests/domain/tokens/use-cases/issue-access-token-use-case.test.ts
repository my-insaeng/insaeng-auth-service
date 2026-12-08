import { describe, expect, it } from "vitest";
import type { SessionUser } from "../../../../src/domain/sessions/session-entity.js";
import { IssueAccessTokenUseCaseImpl } from "../../../../src/domain/tokens/use-cases/issue-access-token-use-case.js";
import {
  aSession,
  FakeSessionsRepo,
} from "../../../support/sessions/fake-repo.js";
import { FakeTokensRepo } from "../../../support/tokens/fake-repo.js";

const cookieHeader = "__Secure-better-auth.session_token=abc";
const refreshedCookie =
  "__Secure-better-auth.session_token=abc; Max-Age=604800; Path=/; HttpOnly; Secure";
const now = new Date("2026-01-01T00:00:00.000Z");
const dayInMs = 24 * 60 * 60 * 1000;

function buildIssueAccessToken(
  user: Partial<SessionUser> = {},
  tokensByCookieHeader: Record<string, string> = { [cookieHeader]: "jwt" },
) {
  const sessions = new FakeSessionsRepo({ [cookieHeader]: aSession(user) }, [
    refreshedCookie,
  ]);
  const tokens = new FakeTokensRepo(tokensByCookieHeader);
  return {
    issueAccessToken: new IssueAccessTokenUseCaseImpl(
      sessions,
      tokens,
      () => now,
    ),
    tokens,
  };
}

describe("IssueAccessTokenUseCaseImpl", () => {
  it("issues a token for a live session with its refreshed cookie", async () => {
    const { issueAccessToken, tokens } = buildIssueAccessToken();

    await expect(issueAccessToken.execute(cookieHeader)).resolves.toEqual({
      token: "jwt",
      setCookies: [refreshedCookie],
    });
    expect(tokens.issuedForCookieHeaders).toEqual([cookieHeader]);
  });

  it.each([undefined, "__Secure-better-auth.session_token=unknown"])(
    "issues no token for the cookie header %j",
    async (unknownCookieHeader) => {
      const { issueAccessToken, tokens } = buildIssueAccessToken();

      await expect(
        issueAccessToken.execute(unknownCookieHeader),
      ).resolves.toBeUndefined();
      expect(tokens.issuedForCookieHeaders).toEqual([]);
    },
  );

  it("issues no token to a user whose ban is still active", async () => {
    const { issueAccessToken, tokens } = buildIssueAccessToken({
      banned: true,
      banExpires: new Date(now.getTime() + dayInMs),
    });

    await expect(
      issueAccessToken.execute(cookieHeader),
    ).resolves.toBeUndefined();
    expect(tokens.issuedForCookieHeaders).toEqual([]);
  });

  it("issues no token when better-auth finds no session to sign for", async () => {
    const { issueAccessToken } = buildIssueAccessToken({}, {});

    await expect(
      issueAccessToken.execute(cookieHeader),
    ).resolves.toBeUndefined();
  });
});
