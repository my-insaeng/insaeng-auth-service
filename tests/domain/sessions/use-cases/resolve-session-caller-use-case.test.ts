import { describe, expect, it } from "vitest";
import type { Session } from "../../../../src/domain/sessions/session-entity.js";
import { ResolveSessionCallerUseCaseImpl } from "../../../../src/domain/sessions/use-cases/resolve-session-caller-use-case.js";
import {
  aSession,
  FakeSessionsRepo,
} from "../../../support/sessions/fake-repo.js";

const cookieHeader = "__Secure-better-auth.session_token=abc";
const now = new Date("2026-01-01T00:00:00.000Z");

function buildResolveSessionCaller(session?: Session) {
  const repo = new FakeSessionsRepo(
    session === undefined ? {} : { [cookieHeader]: session },
  );
  return new ResolveSessionCallerUseCaseImpl(repo, () => now);
}

describe("ResolveSessionCallerUseCaseImpl", () => {
  it("resolves a live session to its user", async () => {
    const resolve = buildResolveSessionCaller(aSession());

    await expect(resolve.execute(cookieHeader)).resolves.toEqual({
      kind: "user",
      id: "alice",
      roles: [],
      email: "alice@example.com",
      name: "Alice",
    });
  });

  it("gives an admin the admin role", async () => {
    const resolve = buildResolveSessionCaller(aSession({ isAdmin: true }));

    await expect(resolve.execute(cookieHeader)).resolves.toMatchObject({
      roles: ["admin"],
    });
  });

  it("resolves no caller without a cookie header", async () => {
    const resolve = buildResolveSessionCaller(aSession());

    await expect(resolve.execute(undefined)).resolves.toBeUndefined();
  });

  it("resolves no caller for an unknown session", async () => {
    const resolve = buildResolveSessionCaller();

    await expect(resolve.execute(cookieHeader)).resolves.toBeUndefined();
  });

  it("resolves no caller for an expired session", async () => {
    const resolve = buildResolveSessionCaller(aSession({ expiresAt: now }));

    await expect(resolve.execute(cookieHeader)).resolves.toBeUndefined();
  });

  it("resolves no caller for a banned admin", async () => {
    const resolve = buildResolveSessionCaller(
      aSession({ isBanned: true, isAdmin: true }),
    );

    await expect(resolve.execute(cookieHeader)).resolves.toBeUndefined();
  });
});
