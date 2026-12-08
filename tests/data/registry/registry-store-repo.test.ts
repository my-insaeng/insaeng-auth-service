import { beforeEach, describe, expect, it } from "vitest";
import { ProviderRegistryStoreRepo } from "../../../src/data/registry/registry-store-repo.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
import {
  migratedBetterAuthSource,
  migratedPool,
} from "../../support/better-auth-flow.js";
import { anApp } from "../../support/registry/fake-repos.js";

const pool = await migratedPool();
const source = await migratedBetterAuthSource(pool);
const repo = new ProviderRegistryStoreRepo(
  source,
  new PostgresDbSource({ pool }),
);

const reader = { name: "reader", description: "Reads notes" };
const writer = { name: "writer", description: "Writes notes" };

async function storedResourceId(identity: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM "oauthResource" WHERE identifier = $1`,
    [identity],
  );
  return rows[0]?.id ?? "";
}

beforeEach(async () => {
  await pool.query(`TRUNCATE "oauthResource", app_role CASCADE`);
});

describe("ProviderRegistryStoreRepo apps", () => {
  it("lists nothing when no app is stored", async () => {
    await expect(repo.listApps()).resolves.toEqual([]);
  });

  it("creates an app as a provider resource with its roles", async () => {
    const app = anApp({ roles: [reader, writer] });

    await repo.upsertApp(app);

    await expect(repo.listApps()).resolves.toEqual([app]);
    await expect(source.findOAuthResource(app.identity)).resolves.toMatchObject(
      {
        identifier: app.identity,
        name: app.name,
        accessTokenTtl: 300,
        disabled: false,
      },
    );
  });

  it("updates an app in place and keeps its resource id", async () => {
    const app = anApp();
    await repo.upsertApp(app);
    const resourceId = await storedResourceId(app.identity);
    const updated = anApp({ displayName: "Notes v2", roles: [writer] });

    await repo.upsertApp(updated);

    await expect(repo.listApps()).resolves.toEqual([updated]);
    await expect(storedResourceId(app.identity)).resolves.toBe(resourceId);
  });

  it("replaces an app's roles, updating, adding and removing them", async () => {
    await repo.upsertApp(anApp({ roles: [reader, writer] }));
    const rereader = { name: "reader", description: "Reads every note" };
    const admin = { name: "admin", description: "Manages notes" };

    await repo.upsertApp(anApp({ roles: [rereader, admin] }));

    await expect(repo.listApps()).resolves.toEqual([
      anApp({ roles: [rereader, admin] }),
    ]);
  });

  it("leaves other apps' roles alone when replacing one app's roles", async () => {
    const photos = anApp({
      identity: "https://photos.apps.jaewonyang.com",
      name: "photos",
      roles: [{ name: "viewer", description: "Views photos" }],
    });
    await repo.upsertApp(anApp());
    await repo.upsertApp(photos);

    await repo.upsertApp(anApp({ roles: [] }));

    await expect(repo.listApps()).resolves.toEqual([
      anApp({ roles: [] }),
      photos,
    ]);
  });

  it("lists an unchanged app identically after another upsert", async () => {
    const app = anApp({ roles: [writer, reader] });
    await repo.upsertApp(app);
    const before = await repo.listApps();

    await repo.upsertApp(app);

    await expect(repo.listApps()).resolves.toEqual(before);
    expect(before).toEqual([app]);
  });

  it("lists apps in identity order", async () => {
    const photos = anApp({
      identity: "https://photos.apps.jaewonyang.com",
      name: "photos",
    });
    const notes = anApp();
    await repo.upsertApp(photos);
    await repo.upsertApp(notes);

    await expect(repo.listApps()).resolves.toEqual([notes, photos]);
  });

  it("disables an app through the provider flag and keeps it listed", async () => {
    const app = anApp();
    await repo.upsertApp(app);

    await repo.disableApp(app.identity);

    await expect(repo.listApps()).resolves.toEqual([
      { ...app, enabled: false },
    ]);
    await expect(source.findOAuthResource(app.identity)).resolves.toMatchObject(
      { disabled: true },
    );
  });

  it("re-enables a disabled app on upsert with the same resource id", async () => {
    const app = anApp();
    await repo.upsertApp(app);
    const resourceId = await storedResourceId(app.identity);
    await repo.disableApp(app.identity);

    await repo.upsertApp(app);

    await expect(repo.listApps()).resolves.toEqual([app]);
    await expect(storedResourceId(app.identity)).resolves.toBe(resourceId);
  });

  it("does nothing when disabling a missing app", async () => {
    await repo.disableApp("https://missing.apps.jaewonyang.com");

    await expect(repo.listApps()).resolves.toEqual([]);
  });

  it("lists a resource with no registry metadata with defaults", async () => {
    const identity = "https://legacy.apps.jaewonyang.com";
    await source.createOAuthResource(identity, { name: "legacy" });

    await expect(repo.listApps()).resolves.toEqual([
      { identity, name: "legacy", displayName: "", roles: [], enabled: true },
    ]);
  });
});
