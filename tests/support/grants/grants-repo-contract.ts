import { beforeEach, describe, expect, it } from "vitest";
import type { GrantsRepo } from "../../../src/domain/grants/grants-repo.js";
import { aUserGrant } from "./fake-repo.js";

const photos = "https://photos.apps.jaewonyang.com";

export function describeGrantsRepoContract(
  name: string,
  makeRepo: () => Promise<GrantsRepo>,
): void {
  describe(`${name} GrantsRepo contract`, () => {
    let repo: GrantsRepo;

    const aliceReadsNotes = aUserGrant();
    const aliceWritesNotes = aUserGrant({ role: "writer" });
    const aliceViewsPhotos = aUserGrant({ app: photos, role: "viewer" });
    const bobReadsNotes = aUserGrant({ subject: { kind: "user", id: "bob" } });
    const clientAliceReadsNotes = aUserGrant({
      subject: { kind: "client", id: "alice" },
    });

    beforeEach(async () => {
      repo = await makeRepo();
    });

    it("lists nothing when empty", async () => {
      await expect(repo.listAll()).resolves.toEqual([]);
    });

    it("lists every added grant", async () => {
      await repo.add(aliceReadsNotes);
      await repo.add(aliceViewsPhotos);
      await repo.add(clientAliceReadsNotes);

      const grants = await repo.listAll();

      expect(grants).toHaveLength(3);
      expect(grants).toEqual(
        expect.arrayContaining([
          aliceReadsNotes,
          aliceViewsPhotos,
          clientAliceReadsNotes,
        ]),
      );
    });

    it("keeps one grant when the same grant is added twice", async () => {
      await repo.add(aliceReadsNotes);
      await repo.add(aUserGrant());

      await expect(repo.listAll()).resolves.toEqual([aliceReadsNotes]);
    });

    it("removes only the matching grant", async () => {
      await repo.add(aliceReadsNotes);
      await repo.add(aliceWritesNotes);
      await repo.add(clientAliceReadsNotes);

      await repo.remove(aliceReadsNotes);

      const grants = await repo.listAll();

      expect(grants).toHaveLength(2);
      expect(grants).toEqual(
        expect.arrayContaining([aliceWritesNotes, clientAliceReadsNotes]),
      );
    });

    it("does nothing when removing a missing grant", async () => {
      await repo.add(aliceReadsNotes);

      await repo.remove(bobReadsNotes);

      await expect(repo.listAll()).resolves.toEqual([aliceReadsNotes]);
    });
  });
}
