import { beforeEach, describe, expect, it } from "vitest";
import { ProviderRegistryStoreRepo } from "../../../src/data/registry/registry-store-repo.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
import { ClientChangeRefused } from "../../../src/domain/registry/registry-entity.js";
import {
  migratedBetterAuthSource,
  migratedPool,
} from "../../support/better-auth-flow.js";
import {
  aClient,
  anApp,
  aServiceClient,
} from "../../support/registry/fake-repos.js";
import { describeRegistryStoreRepoContract } from "../../support/registry/registry-store-repo-contract.js";

const pool = await migratedPool();
const source = await migratedBetterAuthSource(pool);
const repo = new ProviderRegistryStoreRepo(
  source,
  new PostgresDbSource({ pool }),
);

const notes = anApp();
const photos = anApp({
  identity: "https://photos.apps.jaewonyang.com",
  name: "photos",
});
const reader = { name: "reader", description: "Reads notes" };
const writer = { name: "writer", description: "Writes notes" };

async function storedResourceId(identity: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM "oauthResource" WHERE identifier = $1`,
    [identity],
  );
  return rows[0]?.id ?? "";
}

async function storedRowId(clientId: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM "oauthClient" WHERE "clientId" = $1`,
    [clientId],
  );
  return rows[0]?.id ?? "";
}

beforeEach(async () => {
  await pool.query(`TRUNCATE "oauthResource", "oauthClient", app_role CASCADE`);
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

describe("ProviderRegistryStoreRepo clients", () => {
  beforeEach(async () => {
    await repo.upsertApp(notes);
    await repo.upsertApp(photos);
  });

  it("lists nothing when no client is stored", async () => {
    await expect(repo.listClients()).resolves.toEqual([]);
  });

  it("creates clients whose provider client_id is the client's id", async () => {
    await repo.upsertClient(aServiceClient());
    await repo.upsertClient(aClient());

    await expect(repo.listClients()).resolves.toEqual([
      aClient(),
      aServiceClient(),
    ]);
    await expect(
      source.findOAuthClients(["insaeng-cli", "notes-service"]),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          clientId: "insaeng-cli",
          tokenEndpointAuthMethod: "none",
        }),
        expect.objectContaining({
          clientId: "notes-service",
          tokenEndpointAuthMethod: "private_key_jwt",
        }),
      ]),
    );
  });

  it("updates a client in place and keeps its provider row", async () => {
    await repo.upsertClient(aClient());
    const rowId = await storedRowId("insaeng-cli");
    const updated = aClient({
      grantTypes: ["authorization_code", "refresh_token"],
      redirectUris: ["com.jaewonyang.insaeng:/callback"],
    });

    await repo.upsertClient(updated);

    await expect(repo.listClients()).resolves.toEqual([updated]);
    await expect(storedRowId("insaeng-cli")).resolves.toBe(rowId);
  });

  it("skips consent for every client it creates or updates", async () => {
    const skipConsent = async () => {
      const { rows } = await pool.query<{ skipConsent: boolean }>(
        `SELECT "skipConsent" FROM "oauthClient" ORDER BY "clientId"`,
      );
      return rows.map((row) => row.skipConsent);
    };
    await repo.upsertClient(aClient());
    await repo.upsertClient(aServiceClient());
    const created = await skipConsent();
    await pool.query(`UPDATE "oauthClient" SET "skipConsent" = false`);

    await repo.upsertClient(aClient());
    await repo.upsertClient(aServiceClient());

    expect(created).toEqual([true, true]);
    await expect(skipConsent()).resolves.toEqual([true, true]);
  });

  it("lists an unchanged client identically after another upsert", async () => {
    const client = aServiceClient({
      apps: ["https://photos.apps.jaewonyang.com"],
      grants: [
        {
          app: "https://notes.apps.jaewonyang.com",
          roles: ["writer", "reader"],
        },
        { app: "https://photos.apps.jaewonyang.com", roles: ["viewer"] },
      ],
    });
    await repo.upsertClient(client);
    const before = await repo.listClients();

    await repo.upsertClient(client);

    await expect(repo.listClients()).resolves.toEqual(before);
    expect(before).toEqual([client]);
  });

  it("replaces a service client's keys in place", async () => {
    await repo.upsertClient(aServiceClient());
    const rowId = await storedRowId("notes-service");
    const rotated = aServiceClient({
      jwks: [{ kty: "OKP", kid: "key-2", crv: "Ed25519", x: "def" }],
    });

    await repo.upsertClient(rotated);

    await expect(repo.listClients()).resolves.toEqual([rotated]);
    await expect(storedRowId("notes-service")).resolves.toBe(rowId);
  });

  it("disables a client through the provider flag and re-enables it in place", async () => {
    await repo.upsertClient(aServiceClient());
    const rowId = await storedRowId("notes-service");

    await repo.disableClient("notes-service");
    const disabled = await repo.listClients();
    const [provided] = await source.listRegistryOAuthClients();
    await repo.upsertClient(aServiceClient());

    expect(disabled).toEqual([aServiceClient({ enabled: false })]);
    expect(provided?.disabled).toBe(true);
    await expect(repo.listClients()).resolves.toEqual([aServiceClient()]);
    await expect(storedRowId("notes-service")).resolves.toBe(rowId);
  });

  it("does nothing when disabling a missing client", async () => {
    await repo.disableClient("missing");

    await expect(repo.listClients()).resolves.toEqual([]);
  });

  it("refuses a client change before writing anything to the provider", async () => {
    await repo.upsertClient(aClient());
    const before = await source.findOAuthClients(["insaeng-cli"]);

    await expect(
      repo.upsertClient(
        aServiceClient({ id: "insaeng-cli", grants: [], apps: [] }),
      ),
    ).rejects.toBeInstanceOf(ClientChangeRefused);

    await expect(source.findOAuthClients(["insaeng-cli"])).resolves.toEqual(
      before,
    );
    await expect(source.listClientResources("insaeng-cli")).resolves.toEqual([
      "https://notes.apps.jaewonyang.com",
    ]);
  });

  const symmetricKey = { kty: "oct", kid: "sym", k: "c2VjcmV0" };
  const privateKey = {
    kty: "OKP",
    kid: "key-2",
    crv: "Ed25519",
    x: "def",
    d: "c2VjcmV0",
  };

  it.each([
    ["a symmetric key", symmetricKey],
    ["a private key", privateKey],
  ])(
    "refuses to create a service client with %s and stores nothing",
    async (_, key) => {
      await expect(
        repo.upsertClient(aServiceClient({ jwks: [key] })),
      ).rejects.toMatchObject({
        name: "ClientChangeRefused",
        clientId: "notes-service",
        reason: "InvalidJwks",
        message:
          "Client notes-service declares keys the provider refuses: jwks must contain only public asymmetric keys",
      });

      await expect(repo.listClients()).resolves.toEqual([]);
    },
  );

  it("refuses keys the provider rejects and leaves the stored client as it was", async () => {
    await repo.upsertClient(aServiceClient());
    const before = await source.findOAuthClients(["notes-service"]);

    await expect(
      repo.upsertClient(
        aServiceClient({
          jwks: [symmetricKey],
          grants: [{ app: photos.identity, roles: ["viewer"] }],
        }),
      ),
    ).rejects.toMatchObject({
      name: "ClientChangeRefused",
      reason: "InvalidJwks",
    });

    await expect(source.findOAuthClients(["notes-service"])).resolves.toEqual(
      before,
    );
    await expect(source.listClientResources("notes-service")).resolves.toEqual([
      notes.identity,
    ]);
  });
});

describe("ProviderRegistryStoreRepo links", () => {
  beforeEach(async () => {
    await repo.upsertApp(notes);
    await repo.upsertApp(photos);
  });

  it("links a client to the resources of its apps and grants", async () => {
    await repo.upsertClient(
      aServiceClient({
        apps: [notes.identity],
        grants: [{ app: photos.identity, roles: ["viewer"] }],
      }),
    );

    await expect(source.listClientResources("notes-service")).resolves.toEqual(
      expect.arrayContaining([notes.identity, photos.identity]),
    );
  });

  it("relinks a client when its apps change", async () => {
    await repo.upsertClient(aClient());

    await repo.upsertClient(aClient({ apps: [photos.identity] }));

    await expect(source.listClientResources("insaeng-cli")).resolves.toEqual([
      photos.identity,
    ]);
  });

  it("keeps a client's links while it is disabled", async () => {
    await repo.upsertClient(aClient());

    await repo.disableClient("insaeng-cli");

    await expect(source.listClientResources("insaeng-cli")).resolves.toEqual([
      notes.identity,
    ]);
  });
});

describeRegistryStoreRepoContract("ProviderRegistryStoreRepo", async () => {
  await pool.query(`TRUNCATE "oauthResource", "oauthClient", app_role CASCADE`);
  return repo;
});
