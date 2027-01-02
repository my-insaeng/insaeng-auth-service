import { describe, expect, it } from "vitest";
import type { Session } from "../../../../src/domain/sessions/session-entity.js";
import { ResolveSessionCallerUseCaseImpl } from "../../../../src/domain/sessions/use-cases/resolve-session-caller-use-case.js";
import {
  aSession,
  FakeSessionsRepo,
} from "../../../support/sessions/fake-repo.js";

const cookieHeader = "__Secure-better-auth.session_token=abc";
const renewedCookie = `${cookieHeader}; Max-Age=604800`;
const now = new Date("2026-01-01T00:00:00.000Z");
const dayInMs = 24 * 60 * 60 * 1000;

function buildResolveSessionCaller(session?: Session) {
  const repo = new FakeSessionsRepo(
    session === undefined ? {} : { [cookieHeader]: session },
    [renewedCookie],
  );
  return new ResolveSessionCallerUseCaseImpl(repo, () => now);
}

describe("ResolveSessionCallerUseCaseImpl", () => {
  it("resolves a live session to its user", async () => {
    const resolve = buildResolveSessionCaller(aSession());

    await expect(resolve.execute(cookieHeader)).resolves.toEqual({
      caller: {
        kind: "user",
        id: "alice",
        roles: [],
        email: "alice@example.com",
        name: "Alice",
      },
      setCookies: [renewedCookie],
    });
  });

  it("gives an admin among several roles the admin role", async () => {
    const resolve = buildResolveSessionCaller(
      aSession({ roles: ["user", "admin"] }),
    );

    await expect(resolve.execute(cookieHeader)).resolves.toMatchObject({
      caller: { roles: ["admin"] },
    });
  });

  it("resolves no caller without a cookie header", async () => {
    const resolve = buildResolveSessionCaller(aSession());

    await expect(resolve.execute(undefined)).resolves.toEqual({
      caller: undefined,
      setCookies: [],
    });
  });

  it("resolves no caller for an unknown session", async () => {
    const resolve = buildResolveSessionCaller();

    await expect(resolve.execute(cookieHeader)).resolves.toEqual({
      caller: undefined,
      setCookies: [renewedCookie],
    });
  });

  it("resolves no caller for an expired session", async () => {
    const resolve = buildResolveSessionCaller(aSession({}, now));

    await expect(resolve.execute(cookieHeader)).resolves.toEqual({
      caller: undefined,
      setCookies: [renewedCookie],
    });
  });

  it.each([
    ["without an end", null],
    ["until a future time", new Date(now.getTime() + dayInMs)],
  ])("resolves no caller for an admin banned %s", async (_, banExpires) => {
    const resolve = buildResolveSessionCaller(
      aSession({ roles: ["admin"], banned: true, banExpires }),
    );

    await expect(resolve.execute(cookieHeader)).resolves.toEqual({
      caller: undefined,
      setCookies: [renewedCookie],
    });
  });

  it("resolves a user whose ban has ended", async () => {
    const resolve = buildResolveSessionCaller(
      aSession({ banned: true, banExpires: new Date(now.getTime() - dayInMs) }),
    );

    await expect(resolve.execute(cookieHeader)).resolves.toMatchObject({
      caller: { id: "alice" },
    });
  });
});
