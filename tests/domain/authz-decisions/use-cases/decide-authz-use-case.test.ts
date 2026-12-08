import { describe, expect, it } from "vitest";
import type { AuthzDenialReason } from "../../../../src/domain/authz-decisions/authz-decision-entity.js";
import {
  DecideAuthzUseCaseImpl,
  type DecideAuthzInput,
} from "../../../../src/domain/authz-decisions/use-cases/decide-authz-use-case.js";
import type { App } from "../../../../src/domain/registry/registry-entity.js";
import { FakeBearerVerifyRepo } from "../../../support/authz-decisions/fake-repo.js";
import {
  anApp,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";

const notes = anApp();
const cookieHeader = "__Secure-better-auth.session_token=abc";
const backup = { kind: "client", id: "backup", roles: ["reader"] } as const;

function buildDecideAuthz({ apps = [notes] }: { apps?: App[] } = {}) {
  const registry = new FakeRegistryStoreRepo({ apps });
  const bearers = new FakeBearerVerifyRepo().accept(
    "token-for-notes",
    notes.identity,
    backup,
  );
  const decideAuthz = new DecideAuthzUseCaseImpl(registry, bearers);
  const decide = (input: Partial<DecideAuthzInput>) =>
    decideAuthz.execute({
      host: "notes.apps.jaewonyang.com",
      authorizationHeader: undefined,
      cookieHeader: undefined,
      ...input,
    });
  return { bearers, decide };
}

function denial(reason: AuthzDenialReason) {
  return { outcome: "deny", reason };
}

describe("DecideAuthzUseCaseImpl", () => {
  it("allows a bearer token that verifies for the app", async () => {
    const { decide, bearers } = buildDecideAuthz();

    await expect(
      decide({
        host: "Notes.Apps.JaewonYang.com.",
        authorizationHeader: "bearer token-for-notes",
      }),
    ).resolves.toEqual({
      outcome: "allow",
      app: notes.identity,
      credential: "bearer",
      principal: backup,
    });
    expect(bearers.verified).toEqual([
      { token: "token-for-notes", audience: notes.identity },
    ]);
  });

  it("checks only the bearer token when both credentials are sent", async () => {
    const { decide } = buildDecideAuthz();

    await expect(
      decide({ authorizationHeader: "Bearer forged", cookieHeader }),
    ).resolves.toEqual(denial("invalid_bearer"));
  });

  it("denies an authorization header that is not a bearer token", async () => {
    const { decide, bearers } = buildDecideAuthz();

    await expect(
      decide({ authorizationHeader: "Basic dXNlcjpwYXNz" }),
    ).resolves.toEqual(denial("invalid_bearer"));
    expect(bearers.verified).toEqual([]);
  });

  it("denies an unknown or disabled app before checking credentials", async () => {
    const { decide, bearers } = buildDecideAuthz({
      apps: [{ ...notes, enabled: false }],
    });
    const authorizationHeader = "Bearer token-for-notes";

    for (const host of [undefined, "todo.apps.jaewonyang.com", notes.name]) {
      await expect(decide({ host, authorizationHeader })).resolves.toEqual(
        denial("unknown_app"),
      );
    }
    await expect(decide({ cookieHeader })).resolves.toEqual(
      denial("unknown_app"),
    );
    expect(bearers.verified).toEqual([]);
  });

  it("denies a request with no credentials", async () => {
    const { decide } = buildDecideAuthz();

    await expect(
      decide({ authorizationHeader: " ", cookieHeader: "" }),
    ).resolves.toEqual(denial("no_credentials"));
  });
});
