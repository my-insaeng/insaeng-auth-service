import { beforeEach, describe, expect, it } from "vitest";
import type { RegistryStoreRepo } from "../../../src/domain/registry/registry-store-repo.js";
import { aClient, anApp } from "./fake-repos.js";

export function describeRegistryStoreRepoContract(
  name: string,
  makeRepo: () => Promise<RegistryStoreRepo>,
): void {
  describe(`${name} RegistryStoreRepo contract`, () => {
    let repo: RegistryStoreRepo;

    beforeEach(async () => {
      repo = await makeRepo();
    });

    it("lists nothing when empty", async () => {
      await expect(repo.listApps()).resolves.toEqual([]);
      await expect(repo.listClients()).resolves.toEqual([]);
    });

    it("lists upserted apps and clients", async () => {
      const app = anApp();
      const client = aClient({
        type: "service",
        jwks: [{ kty: "OKP", kid: "key-1", crv: "Ed25519", x: "abc" }],
        grants: [{ app: app.identity, roles: ["reader"] }],
      });

      await repo.upsertApp(app);
      await repo.upsertClient(client);

      await expect(repo.listApps()).resolves.toEqual([app]);
      await expect(repo.listClients()).resolves.toEqual([client]);
    });

    it("updates an app in place by identity", async () => {
      await repo.upsertApp(anApp());
      const updated = anApp({
        displayName: "Notes v2",
        roles: [{ name: "writer", description: "Writes notes" }],
      });

      await repo.upsertApp(updated);

      await expect(repo.listApps()).resolves.toEqual([updated]);
    });

    it("updates a client in place by id", async () => {
      await repo.upsertApp(anApp());
      await repo.upsertClient(aClient());
      const updated = aClient({
        grantTypes: ["authorization_code", "refresh_token"],
        redirectUris: ["com.jaewonyang.insaeng:/callback"],
      });

      await repo.upsertClient(updated);

      await expect(repo.listClients()).resolves.toEqual([updated]);
    });

    it("disables an app and keeps it listed", async () => {
      const app = anApp();
      await repo.upsertApp(app);

      await repo.disableApp(app.identity);

      await expect(repo.listApps()).resolves.toEqual([
        { ...app, enabled: false },
      ]);
    });

    it("disables a client and keeps its grants", async () => {
      const client = aClient({
        grants: [
          { app: "https://notes.apps.jaewonyang.com", roles: ["reader"] },
        ],
      });
      await repo.upsertApp(anApp());
      await repo.upsertClient(client);

      await repo.disableClient(client.id);

      await expect(repo.listClients()).resolves.toEqual([
        { ...client, enabled: false },
      ]);
    });

    it("re-enables a disabled app and client on upsert", async () => {
      const app = anApp();
      const client = aClient();
      await repo.upsertApp(app);
      await repo.upsertClient(client);
      await repo.disableApp(app.identity);
      await repo.disableClient(client.id);

      await repo.upsertApp(app);
      await repo.upsertClient(client);

      await expect(repo.listApps()).resolves.toEqual([app]);
      await expect(repo.listClients()).resolves.toEqual([client]);
    });

    it("does nothing when disabling a missing app or client", async () => {
      await repo.disableApp("https://missing.apps.jaewonyang.com");
      await repo.disableClient("missing");

      await expect(repo.listApps()).resolves.toEqual([]);
      await expect(repo.listClients()).resolves.toEqual([]);
    });
  });
}
