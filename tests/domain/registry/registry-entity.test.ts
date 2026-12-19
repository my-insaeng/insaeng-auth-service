import { describe, expect, it } from "vitest";
import {
  appIdentity,
  declaredRegistryProblems,
  type DeclaredApp,
  type DeclaredClient,
} from "../../../src/domain/registry/registry-entity.js";

describe("appIdentity", () => {
  it("prefixes the host with https://", () => {
    expect(appIdentity("notes.apps.jaewonyang.com")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
  });

  it("drops trailing slashes and dots", () => {
    expect(appIdentity("notes.apps.jaewonyang.com/")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
    expect(appIdentity("notes.apps.jaewonyang.com.")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
  });

  it("lowercases and trims the host", () => {
    expect(appIdentity("  Notes.Apps.JaewonYang.com ")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
  });
});

describe("declaredRegistryProblems", () => {
  const notesApp: DeclaredApp = {
    name: "notes",
    host: "notes.apps.example.test",
    displayName: "Notes",
    roles: [{ name: "reader", description: "" }],
  };
  const indexerClient: DeclaredClient = {
    name: "notes-indexer",
    type: "service",
    redirectUris: [],
    grantTypes: [],
    apps: ["notes"],
    jwks: [{ kty: "OKP" }],
    grants: [{ app: "notes", roles: ["reader"] }],
  };

  it("finds nothing wrong with a consistent registry", () => {
    expect(
      declaredRegistryProblems({ apps: [notesApp], clients: [indexerClient] }),
    ).toEqual([]);
  });

  it("finds duplicate app names and hosts", () => {
    expect(
      declaredRegistryProblems({
        apps: [
          notesApp,
          { ...notesApp, host: "other.test" },
          { ...notesApp, name: "tasks", host: "Notes.Apps.Example.Test." },
        ],
        clients: [],
      }),
    ).toEqual([
      "Duplicate app name notes",
      "Duplicate app host Notes.Apps.Example.Test.",
    ]);
  });

  it("finds duplicate client names", () => {
    expect(
      declaredRegistryProblems({
        apps: [notesApp],
        clients: [indexerClient, indexerClient],
      }),
    ).toEqual(["Duplicate client name notes-indexer"]);
  });

  it("finds clients and grants that name unknown apps", () => {
    expect(
      declaredRegistryProblems({
        apps: [notesApp],
        clients: [
          {
            ...indexerClient,
            apps: ["tasks"],
            grants: [{ app: "tasks", roles: ["reader"] }],
          },
        ],
      }),
    ).toEqual([
      "Client notes-indexer names unknown app tasks",
      "Client notes-indexer grants unknown app tasks",
    ]);
  });

  it("finds granted roles that the app does not declare", () => {
    expect(
      declaredRegistryProblems({
        apps: [notesApp],
        clients: [
          { ...indexerClient, grants: [{ app: "notes", roles: ["admin"] }] },
        ],
      }),
    ).toEqual([
      "Client notes-indexer grants role admin that app notes does not declare",
    ]);
  });
});
