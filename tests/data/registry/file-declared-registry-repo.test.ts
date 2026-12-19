import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FileDeclaredRegistryRepo } from "../../../src/data/registry/file-declared-registry-repo.js";
import { FsJsonFileSource } from "../../../src/data/sources/file/json-file-source.js";
import { InvalidDeclaredRegistry } from "../../../src/domain/registry/registry-entity.js";

const notesApp = {
  name: "notes",
  host: "notes.apps.example.test",
  displayName: "Notes",
  roles: [{ name: "reader", description: "Reads notes" }, { name: "writer" }],
};

const webClient = {
  name: "notes-web",
  type: "public",
  redirectUris: ["https://notes.example.test/callback"],
  grantTypes: ["authorization_code", "refresh_token"],
  apps: ["notes"],
};

const indexerClient = {
  name: "notes-indexer",
  type: "service",
  jwks: [{ kty: "OKP", crv: "Ed25519", x: "abc", kid: "indexer-1" }],
  grants: [{ app: "notes", roles: ["reader"] }],
};

async function repoFor(registry: unknown): Promise<FileDeclaredRegistryRepo> {
  const path = join(
    await mkdtemp(join(tmpdir(), "registry-")),
    "registry.json",
  );
  await writeFile(path, JSON.stringify(registry));
  return new FileDeclaredRegistryRepo(new FsJsonFileSource(), path);
}

describe("FileDeclaredRegistryRepo", () => {
  it("maps the file onto declared apps and clients", async () => {
    const repo = await repoFor({
      apps: [notesApp],
      clients: [webClient, indexerClient],
    });

    expect(await repo.listApps()).toEqual([
      {
        ...notesApp,
        roles: [
          { name: "reader", description: "Reads notes" },
          { name: "writer", description: "" },
        ],
      },
    ]);
    expect(await repo.listClients()).toEqual([
      { ...webClient, jwks: [], grants: [] },
      { ...indexerClient, redirectUris: [], grantTypes: [], apps: [] },
    ]);
  });

  it("refuses a grant type it does not support", async () => {
    const repo = await repoFor({
      apps: [notesApp],
      clients: [{ ...webClient, grantTypes: ["client_credentials"] }],
    });

    await expect(repo.listClients()).rejects.toThrow(
      /clients\[0\]\.grantTypes\[0\]/,
    );
  });

  it("refuses a public client without redirect URIs", async () => {
    const repo = await repoFor({
      apps: [notesApp],
      clients: [{ ...webClient, redirectUris: undefined }],
    });

    await expect(repo.listClients()).rejects.toThrow(
      /clients\[0\]\.redirectUris/,
    );
  });

  it("refuses a service client without keys", async () => {
    const repo = await repoFor({
      apps: [notesApp],
      clients: [{ ...indexerClient, jwks: [] }],
    });

    await expect(repo.listClients()).rejects.toThrow(/clients\[0\]\.jwks/);
  });

  it("refuses a registry that breaks the registry rules", async () => {
    const repo = await repoFor({ apps: [notesApp, notesApp], clients: [] });

    await expect(repo.listApps()).rejects.toThrow(InvalidDeclaredRegistry);
    await expect(repo.listApps()).rejects.toThrow(/Duplicate app name notes/);
  });

  it("reads the registry file shipped at the repo root", async () => {
    const repo = new FileDeclaredRegistryRepo(
      new FsJsonFileSource(),
      fileURLToPath(new URL("../../../registry.json", import.meta.url)),
    );

    await expect(repo.listApps()).resolves.toEqual([]);
    await expect(repo.listClients()).resolves.toEqual([
      {
        name: "insaeng-cli",
        type: "public",
        redirectUris: ["http://127.0.0.1/callback"],
        grantTypes: ["authorization_code", "refresh_token"],
        apps: [],
        jwks: [],
        grants: [],
      },
    ]);
  });
});
