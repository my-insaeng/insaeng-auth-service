import { describe, expect, it } from "vitest";
import type { GrantSubject } from "../../../src/domain/grants/grant-entity.js";
import type { PrincipalRolesRepo } from "../../../src/domain/grants/principal-roles-repo.js";
import { anApp, aServiceClient } from "../registry/fake-repos.js";
import {
  aPrincipalRolesUser,
  type PrincipalRolesWorld,
} from "./fake-principal-roles-repo.js";
import { aUserGrant } from "./fake-repo.js";

export const notes = anApp({
  roles: [
    { name: "reader", description: "Reads notes" },
    { name: "writer", description: "Writes notes" },
  ],
});
export const photos = anApp({
  identity: "https://photos.apps.jaewonyang.com",
  name: "photos",
  roles: [{ name: "viewer", description: "Views photos" }],
});
export const alice = aPrincipalRolesUser();
export const backup = aServiceClient({
  id: "backup",
  grants: [{ app: notes.identity, roles: ["writer", "reader", "archiver"] }],
});
export const world: PrincipalRolesWorld = {
  users: [alice],
  apps: [notes, photos],
  clients: [backup],
  grants: [
    aUserGrant({ role: "writer" }),
    aUserGrant({ role: "reader" }),
    aUserGrant({ role: "editor" }),
    aUserGrant({ app: photos.identity, role: "viewer" }),
  ],
};

const aliceSubject: GrantSubject = { kind: "user", id: "alice" };
const backupSubject: GrantSubject = { kind: "client", id: "backup" };
const hourMs = 60 * 60 * 1000;

export function describePrincipalRolesRepoContract(
  name: string,
  makeRepo: (world: PrincipalRolesWorld) => Promise<PrincipalRolesRepo>,
): void {
  describe(`${name} PrincipalRolesRepo contract`, () => {
    async function rolesFor(
      subject: GrantSubject,
      app: string,
      changes: Partial<PrincipalRolesWorld> = {},
    ) {
      const repo = await makeRepo({ ...world, ...changes });
      return repo.rolesFor({ subject, app });
    }

    it("gives a user's granted roles the app defines, with email and name", async () => {
      await expect(rolesFor(aliceSubject, notes.identity)).resolves.toEqual({
        roles: ["reader", "writer"],
        email: "alice@example.com",
        name: "Alice",
      });
    });

    it("gives only the requested app's roles", async () => {
      await expect(rolesFor(aliceSubject, photos.identity)).resolves.toEqual(
        expect.objectContaining({ roles: ["viewer"] }),
      );
    });

    it("drops a granted role the app no longer defines", async () => {
      const readerOnly = {
        ...notes,
        roles: notes.roles.filter((role) => role.name === "reader"),
      };

      await expect(
        rolesFor(aliceSubject, notes.identity, { apps: [readerOnly] }),
      ).resolves.toEqual(expect.objectContaining({ roles: ["reader"] }));
    });

    it("gives no roles on a disabled or unknown app", async () => {
      const disabled = { ...notes, enabled: false };

      await expect(
        rolesFor(aliceSubject, notes.identity, { apps: [disabled] }),
      ).resolves.toEqual(expect.objectContaining({ roles: [] }));
      await expect(
        rolesFor(aliceSubject, "https://todo.apps.jaewonyang.com"),
      ).resolves.toEqual(expect.objectContaining({ roles: [] }));
    });

    it("gives a client its declared roles the app defines, with no email or name", async () => {
      await expect(rolesFor(backupSubject, notes.identity)).resolves.toEqual({
        roles: ["reader", "writer"],
      });
    });

    it("gives a disabled or unknown client no roles", async () => {
      const disabled = { ...backup, enabled: false };

      await expect(
        rolesFor(backupSubject, notes.identity, { clients: [disabled] }),
      ).resolves.toEqual({ roles: [] });
      await expect(
        rolesFor({ kind: "client", id: "alice" }, notes.identity),
      ).resolves.toEqual({ roles: [] });
    });

    it("gives nothing for a banned or unknown user", async () => {
      const inAnHour = new Date(Date.now() + hourMs);

      await expect(
        rolesFor(aliceSubject, notes.identity, {
          users: [{ ...alice, banned: true }],
        }),
      ).resolves.toBeUndefined();
      await expect(
        rolesFor(aliceSubject, notes.identity, {
          users: [{ ...alice, banned: true, banExpires: inAnHour }],
        }),
      ).resolves.toBeUndefined();
      await expect(
        rolesFor(aliceSubject, notes.identity, { users: [], grants: [] }),
      ).resolves.toBeUndefined();
    });

    it("gives roles once a temporary ban has expired", async () => {
      const anHourAgo = new Date(Date.now() - hourMs);

      await expect(
        rolesFor(aliceSubject, notes.identity, {
          users: [{ ...alice, banned: true, banExpires: anHourAgo }],
        }),
      ).resolves.toEqual(
        expect.objectContaining({ roles: ["reader", "writer"] }),
      );
    });
  });
}
