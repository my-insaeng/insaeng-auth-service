import { fileURLToPath } from "node:url";
import { createAuth } from "@insaeng/auth";
import { TestIssuerSource } from "@insaeng/auth/testing";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { BearerAuthenticationMiddleware } from "../../../../src/app/http/bearer-authentication-middleware.js";
import { HealthRoute } from "../../../../src/app/http/health/health-route.js";
import { HonoHttpServer } from "../../../../src/app/http/http-server.js";
import { NotesRoute } from "../../../../src/app/http/notes/notes-route.js";
import type { Note } from "../../../../src/domain/notes/note-entity.js";
import { CreateNoteUseCaseImpl } from "../../../../src/domain/notes/use-cases/create-note-use-case.js";
import { GetNoteUseCaseImpl } from "../../../../src/domain/notes/use-cases/get-note-use-case.js";
import { ListNotesUseCaseImpl } from "../../../../src/domain/notes/use-cases/list-notes-use-case.js";
import { RemoveNoteUseCaseImpl } from "../../../../src/domain/notes/use-cases/remove-note-use-case.js";
import { FakeNotesRepo, aNote } from "../../../support/notes/fake-repo.js";

const problemContentType = "application/problem+json";
const fixedNow = new Date("2026-06-01T12:00:00.000Z");
const authzDir = fileURLToPath(new URL("../../../../authz", import.meta.url));
const issuer = await TestIssuerSource.create();
const auth = createAuth({
  keys: issuer.keys,
  issuer: issuer.issuer,
  audience: issuer.audience,
  authzDir,
});
const rolesByUser: Record<string, string[]> = {
  alice: ["editor"],
  bob: ["editor"],
  victor: ["viewer"],
  nadia: [],
};
const tokens = new Map(
  await Promise.all(
    Object.entries(rolesByUser).map(
      async ([user, roles]) =>
        [user, await issuer.signAccessToken({ sub: user, roles })] as const,
    ),
  ),
);

function buildApp(...seed: Note[]) {
  const repo = new FakeNotesRepo(...seed);
  let counter = 0;
  const clock = { now: () => fixedNow };
  const ids = {
    next: () => {
      counter += 1;
      return `generated-${String(counter)}`;
    },
  };
  const { assertCan } = auth;
  const get = new GetNoteUseCaseImpl(repo, assertCan);
  const notes = {
    create: new CreateNoteUseCaseImpl(repo, clock, ids, assertCan),
    list: new ListNotesUseCaseImpl(repo, assertCan),
    get,
    remove: new RemoveNoteUseCaseImpl(repo, get, assertCan),
  };
  const { app } = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new BearerAuthenticationMiddleware(auth.verifyAccessToken),
    publicRoutes: [new HealthRoute(() => true)],
    routes: [new NotesRoute(notes)],
  });
  return { app, repo };
}

function as(userId: string, init: RequestInit = {}): RequestInit {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${tokens.get(userId) ?? "unsigned"}`);
  return { ...init, headers };
}

function jsonBody(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

async function expectProblem(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toBe(problemContentType);
  const body = (await response.json()) as { status: number; detail: string };
  expect(body.status).toBe(status);
  return body;
}

describe("POST /notes", () => {
  it("creates a note owned by the caller", async () => {
    const { app, repo } = buildApp();
    const response = await app.request(
      "/notes",
      as("alice", jsonBody({ title: "  Groceries  ", body: "milk, eggs" })),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      id: "generated-1",
      ownerId: "alice",
      title: "Groceries",
      body: "milk, eggs",
      createdAt: "2026-06-01T12:00:00.000Z",
    });
    expect(repo.notes.get("generated-1")?.ownerId).toBe("alice");
  });

  it("answers an invalid title with a 400 problem", async () => {
    const { app, repo } = buildApp();
    const response = await app.request(
      "/notes",
      as("alice", jsonBody({ title: "   ", body: "" })),
    );
    const body = await expectProblem(response, 400);
    expect(body).toMatchObject({ errors: [{ path: "title" }] });
    expect(repo.notes.size).toBe(0);
  });

  it("answers a viewer with a 403 problem and stores nothing", async () => {
    const { app, repo } = buildApp();
    const response = await app.request(
      "/notes",
      as("victor", jsonBody({ title: "Groceries", body: "" })),
    );
    const body = await expectProblem(response, 403);
    expect(body.detail).toBe("The caller may not notes:create");
    expect(repo.notes.size).toBe(0);
  });

  it("answers a malformed body with a 400 problem", async () => {
    const { app } = buildApp();
    const response = await app.request(
      "/notes",
      as("alice", jsonBody({ title: 42 })),
    );
    await expectProblem(response, 400);
  });
});

describe("GET /notes", () => {
  it("lists only the caller's notes, newest first", async () => {
    const { app } = buildApp(
      aNote({ id: "a-old", createdAt: new Date("2026-01-01T00:00:00Z") }),
      aNote({ id: "a-new", createdAt: new Date("2026-02-01T00:00:00Z") }),
      aNote({ id: "b-1", ownerId: "bob" }),
    );
    const response = await app.request("/notes", as("alice"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      notes: { id: string; ownerId: string; createdAt: string }[];
    };
    expect(body.notes.map((note) => note.id)).toEqual(["a-new", "a-old"]);
    expect(body.notes[0]?.createdAt).toBe("2026-02-01T00:00:00.000Z");
  });

  it("lets a viewer list their notes", async () => {
    const { app } = buildApp(aNote({ ownerId: "victor" }));
    const response = await app.request("/notes", as("victor"));
    expect(response.status).toBe(200);
  });

  it("answers a caller without a role with a 403 problem", async () => {
    const { app } = buildApp();
    const response = await app.request("/notes", as("nadia"));
    await expectProblem(response, 403);
  });

  it("answers with an empty list when the caller has no notes", async () => {
    const { app } = buildApp(aNote({ ownerId: "bob" }));
    const response = await app.request("/notes", as("alice"));
    expect(await response.json()).toEqual({ notes: [] });
  });
});

describe("GET /notes/{id}", () => {
  it("answers with the note", async () => {
    const { app } = buildApp(aNote({ id: "note-1" }));
    const response = await app.request("/notes/note-1", as("alice"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      id: "note-1",
      ownerId: "alice",
      title: "Groceries",
      body: "milk, eggs",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("lets a viewer read another user's note", async () => {
    const { app } = buildApp(aNote({ id: "note-1" }));
    const response = await app.request("/notes/note-1", as("victor"));
    expect(response.status).toBe(200);
  });

  it("answers a caller without a role with a 403 problem", async () => {
    const { app } = buildApp(aNote({ id: "note-1" }));
    const response = await app.request("/notes/note-1", as("nadia"));
    await expectProblem(response, 403);
  });

  it("answers a missing note with a 404 problem", async () => {
    const { app } = buildApp();
    const response = await app.request("/notes/nope", as("alice"));
    const body = await expectProblem(response, 404);
    expect(body.detail).toBe("Note nope not found");
  });
});

describe("DELETE /notes/{id}", () => {
  it("deletes the caller's note with 204", async () => {
    const { app, repo } = buildApp(aNote({ id: "note-1" }));
    const response = await app.request(
      "/notes/note-1",
      as("alice", { method: "DELETE" }),
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(repo.notes.has("note-1")).toBe(false);
  });

  it("answers another user's note with a 403 problem and keeps it", async () => {
    const { app, repo } = buildApp(aNote({ id: "note-1" }));
    const response = await app.request(
      "/notes/note-1",
      as("bob", { method: "DELETE" }),
    );
    const body = await expectProblem(response, 403);
    expect(body.detail).toBe("The caller may not notes:delete");
    expect(repo.notes.has("note-1")).toBe(true);
  });

  it("answers a missing note with a 404 problem", async () => {
    const { app } = buildApp();
    const response = await app.request(
      "/notes/nope",
      as("alice", { method: "DELETE" }),
    );
    await expectProblem(response, 404);
  });
});

describe("authentication", () => {
  const requests: [string, string, RequestInit][] = [
    ["POST", "/notes", jsonBody({ title: "Groceries", body: "" })],
    ["GET", "/notes", {}],
    ["GET", "/notes/note-1", {}],
    ["DELETE", "/notes/note-1", { method: "DELETE" }],
  ];

  it.each(requests)(
    "answers %s %s without a bearer token with a 401 problem",
    async (_method, path, init) => {
      const { app, repo } = buildApp(aNote({ id: "note-1" }));
      const response = await app.request(path, init);
      const body = await expectProblem(response, 401);
      expect(body.detail).toBe("A valid bearer access token is required");
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
      expect(repo.notes.size).toBe(1);
    },
  );

  it.each(requests)(
    "answers %s %s with a token from another issuer with a 401 problem",
    async (_method, path, init) => {
      const { app, repo } = buildApp(aNote({ id: "note-1" }));
      const stranger = await TestIssuerSource.create({
        issuer: issuer.issuer,
        audience: issuer.audience,
      });
      const headers = new Headers(init.headers);
      headers.set(
        "Authorization",
        `Bearer ${await stranger.signAccessToken({ sub: "alice", roles: [] })}`,
      );
      const response = await app.request(path, { ...init, headers });
      await expectProblem(response, 401);
      expect(repo.notes.size).toBe(1);
    },
  );
});

describe("unexpected errors", () => {
  it("fall through to the 500 problem", async () => {
    const { app, repo } = buildApp();
    repo.listByOwner = () => Promise.reject(new Error("connection reset"));
    const response = await app.request("/notes", as("alice"));
    const body = await expectProblem(response, 500);
    expect(body.detail).toBe("An unexpected error occurred.");
  });
});

describe("the OpenAPI document", () => {
  it("lists every health and notes operation", async () => {
    const { app } = buildApp();
    const response = await app.request("/openapi.json");
    const document = (await response.json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    const operations = Object.entries(document.paths).flatMap(
      ([path, methods]) =>
        Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
    );
    expect(operations.sort()).toEqual([
      "DELETE /notes/{id}",
      "GET /healthz",
      "GET /notes",
      "GET /notes/{id}",
      "GET /readyz",
      "POST /notes",
    ]);
  });

  it("describes the notes routes and the permission each requires", async () => {
    const { app } = buildApp();
    const response = await app.request("/openapi.json");
    const document = (await response.json()) as {
      paths: Record<
        string,
        Record<
          string,
          {
            security?: Record<string, string[]>[];
            responses: Record<string, unknown>;
          }
        >
      >;
    };
    const operations = {
      post: document.paths["/notes"]?.post,
      list: document.paths["/notes"]?.get,
      get: document.paths["/notes/{id}"]?.get,
      delete: document.paths["/notes/{id}"]?.delete,
    };
    expect(Object.keys(operations.post?.responses ?? {})).toEqual(
      expect.arrayContaining(["201", "400", "401", "403"]),
    );
    expect(Object.keys(operations.list?.responses ?? {})).toEqual(
      expect.arrayContaining(["200", "401", "403"]),
    );
    expect(Object.keys(operations.get?.responses ?? {})).toEqual(
      expect.arrayContaining(["200", "401", "403", "404"]),
    );
    expect(Object.keys(operations.delete?.responses ?? {})).toEqual(
      expect.arrayContaining(["204", "401", "403", "404"]),
    );
    expect(operations.post?.security).toEqual([{ insaeng: ["notes:create"] }]);
    expect(operations.list?.security).toEqual([{ insaeng: ["notes:list"] }]);
    expect(operations.get?.security).toEqual([{ insaeng: ["notes:read"] }]);
    expect(operations.delete?.security).toEqual([
      { insaeng: ["notes:delete"] },
    ]);
  });
});
