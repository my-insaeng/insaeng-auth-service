import { describe, expect, it } from "vitest";
import {
  BuildClaimsUseCaseImpl,
  type BuildClaimsInput,
} from "../../../../src/domain/tokens/use-cases/build-claims-use-case.js";
import type { AccessTokenClaims } from "../../../../src/domain/tokens/token-entity.js";
import {
  FakePrincipalRolesRepo,
  type PrincipalRolesUser,
} from "../../../support/grants/fake-principal-roles-repo.js";
import {
  alice,
  notes,
  world,
} from "../../../support/grants/principal-roles-repo-contract.js";

function buildClaims(
  input: BuildClaimsInput,
  ...users: PrincipalRolesUser[]
): Promise<AccessTokenClaims | undefined> {
  return new BuildClaimsUseCaseImpl(
    new FakePrincipalRolesRepo({ ...world, users }),
  ).execute(input);
}

describe("BuildClaimsUseCaseImpl", () => {
  it("builds a user's claims with their roles, email and name", async () => {
    await expect(
      buildClaims(
        { subject: { kind: "user", id: "alice" }, app: notes.identity },
        alice,
      ),
    ).resolves.toEqual({
      sub: "alice",
      aud: notes.identity,
      roles: ["reader", "writer"],
      email: "alice@example.com",
      name: "Alice",
    });
  });

  it("adds client_id when an OAuth client asked for the token", async () => {
    await expect(
      buildClaims(
        {
          subject: { kind: "user", id: "alice" },
          app: notes.identity,
          clientId: "insaeng-cli",
        },
        alice,
      ),
    ).resolves.toMatchObject({ sub: "alice", client_id: "insaeng-cli" });
  });

  it("builds a client's claims with roles and no email or name", async () => {
    await expect(
      buildClaims({
        subject: { kind: "client", id: "backup" },
        app: notes.identity,
        clientId: "backup",
      }),
    ).resolves.toEqual({
      sub: "backup",
      aud: notes.identity,
      roles: ["reader", "writer"],
      client_id: "backup",
    });
  });

  it("builds claims with no roles on an app the subject has none on", async () => {
    const todo = "https://todo.apps.jaewonyang.com";

    await expect(
      buildClaims({ subject: { kind: "user", id: "alice" }, app: todo }, alice),
    ).resolves.toMatchObject({ sub: "alice", aud: todo, roles: [] });
  });

  it("builds no claims for a banned user", async () => {
    await expect(
      buildClaims(
        { subject: { kind: "user", id: "alice" }, app: notes.identity },
        { ...alice, banned: true },
      ),
    ).resolves.toBeUndefined();
  });

  it("builds no claims for an unknown user", async () => {
    await expect(
      buildClaims({
        subject: { kind: "user", id: "alice" },
        app: notes.identity,
      }),
    ).resolves.toBeUndefined();
  });
});
