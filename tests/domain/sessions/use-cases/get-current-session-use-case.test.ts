import { describe, expect, it } from "vitest";
import type { SessionUser } from "../../../../src/domain/sessions/session-entity.js";
import { GetCurrentSessionUseCaseImpl } from "../../../../src/domain/sessions/use-cases/get-current-session-use-case.js";
import {
  aSession,
  FakeSessionsRepo,
} from "../../../support/sessions/fake-repo.js";

const cookieHeader = "__Secure-better-auth.session_token=abc";
const refreshedCookie =
  "__Secure-better-auth.session_token=abc; Max-Age=604800; Path=/; HttpOnly; Secure";
const now = new Date("2026-01-01T00:00:00.000Z");
const dayInMs = 24 * 60 * 60 * 1000;

function buildGetCurrentSession(user: Partial<SessionUser> = {}) {
  const repo = new FakeSessionsRepo({ [cookieHeader]: aSession(user) }, [
    refreshedCookie,
  ]);
  return new GetCurrentSessionUseCaseImpl(repo, () => now);
}

describe("GetCurrentSessionUseCaseImpl", () => {
  it("gets the session with its refreshed cookie", async () => {
    const getCurrentSession = buildGetCurrentSession();

    await expect(getCurrentSession.execute(cookieHeader)).resolves.toEqual({
      current: aSession(),
      setCookies: [refreshedCookie],
    });
  });

  it("gets no session without a cookie header", async () => {
    const getCurrentSession = buildGetCurrentSession();

    await expect(getCurrentSession.execute(undefined)).resolves.toEqual({
      current: null,
      setCookies: [],
    });
  });

  it.each([
    ["without an end", null],
    ["until a future time", new Date(now.getTime() + dayInMs)],
  ])(
    "hides the session of a user banned %s but keeps its cookies",
    async (_, banExpires) => {
      const getCurrentSession = buildGetCurrentSession({
        banned: true,
        banExpires,
      });

      await expect(getCurrentSession.execute(cookieHeader)).resolves.toEqual({
        current: null,
        setCookies: [refreshedCookie],
      });
    },
  );

  it("gets the session of a user whose ban has ended", async () => {
    const getCurrentSession = buildGetCurrentSession({
      banned: true,
      banExpires: new Date(now.getTime() - dayInMs),
    });

    await expect(
      getCurrentSession.execute(cookieHeader),
    ).resolves.toMatchObject({ current: { user: { id: "alice" } } });
  });
});
