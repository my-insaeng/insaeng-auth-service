import { describe, expect, it } from "vitest";
import type { GateRejection } from "../../../../src/domain/gate/gate-entity.js";
import {
  ResolveGateCallerUseCaseImpl,
  type ResolveGateCallerInput,
} from "../../../../src/domain/gate/use-cases/resolve-gate-caller-use-case.js";
import type { App } from "../../../../src/domain/registry/registry-entity.js";
import { FakeBearerVerifyRepo } from "../../../support/gate/fake-repo.js";
import {
  anApp,
  FakeRegistryStoreRepo,
} from "../../../support/registry/fake-repos.js";

const notes = anApp();
const cookieHeader = "__Secure-better-auth.session_token=abc";
const backup = { kind: "client", id: "backup", roles: ["reader"] } as const;

function buildGate({ apps = [notes] }: { apps?: App[] } = {}) {
  const registry = new FakeRegistryStoreRepo({ apps });
  const bearers = new FakeBearerVerifyRepo().accept(
    "token-for-notes",
    notes.identity,
    backup,
  );
  const gate = new ResolveGateCallerUseCaseImpl(registry, bearers);
  const resolve = (input: Partial<ResolveGateCallerInput>) =>
    gate.execute({
      host: "notes.apps.jaewonyang.com",
      authorizationHeader: undefined,
      cookieHeader: undefined,
      ...input,
    });
  return { bearers, resolve };
}

function rejection(reason: GateRejection) {
  return { outcome: "rejected", reason };
}

describe("ResolveGateCallerUseCaseImpl", () => {
  it("allows a bearer token that verifies for the app", async () => {
    const { resolve, bearers } = buildGate();

    await expect(
      resolve({
        host: "Notes.Apps.JaewonYang.com.",
        authorizationHeader: "bearer token-for-notes",
      }),
    ).resolves.toEqual({
      outcome: "allowed",
      app: notes.identity,
      credential: "bearer",
      principal: backup,
    });
    expect(bearers.verified).toEqual([
      { token: "token-for-notes", audience: notes.identity },
    ]);
  });

  it("checks only the bearer token when both credentials are sent", async () => {
    const { resolve } = buildGate();

    await expect(
      resolve({ authorizationHeader: "Bearer forged", cookieHeader }),
    ).resolves.toEqual(rejection("invalid_bearer"));
  });

  it("rejects an authorization header that is not a bearer token", async () => {
    const { resolve, bearers } = buildGate();

    await expect(
      resolve({ authorizationHeader: "Basic dXNlcjpwYXNz" }),
    ).resolves.toEqual(rejection("invalid_bearer"));
    expect(bearers.verified).toEqual([]);
  });

  it("rejects an unknown or disabled app before checking credentials", async () => {
    const { resolve, bearers } = buildGate({
      apps: [{ ...notes, enabled: false }],
    });
    const authorizationHeader = "Bearer token-for-notes";

    for (const host of [undefined, "todo.apps.jaewonyang.com", notes.name]) {
      await expect(resolve({ host, authorizationHeader })).resolves.toEqual(
        rejection("unknown_app"),
      );
    }
    await expect(resolve({ cookieHeader })).resolves.toEqual(
      rejection("unknown_app"),
    );
    expect(bearers.verified).toEqual([]);
  });

  it("rejects a request with no credentials", async () => {
    const { resolve } = buildGate();

    await expect(
      resolve({ authorizationHeader: " ", cookieHeader: "" }),
    ).resolves.toEqual(rejection("no_credentials"));
  });
});
