import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createAuth } from "@insaeng/auth";
import pino from "pino";
import type { Logger } from "pino";
import type { AppConfig } from "./app/app-config.js";
import { BearerAuthenticationMiddleware } from "./app/http/bearer-authentication-middleware.js";
import { HealthRoute } from "./app/http/health/health-route.js";
import { HonoHttpServer } from "./app/http/http-server.js";
import type { HttpServer } from "./app/http/http-server.js";
import { NotesRoute } from "./app/http/notes/notes-route.js";
import { PostgresNotesRepo } from "./data/notes/notes-repo.js";
import { PostgresDbSource } from "./data/sources/db/db-source.js";
import { CreateNoteUseCaseImpl } from "./domain/notes/use-cases/create-note-use-case.js";
import { GetNoteUseCaseImpl } from "./domain/notes/use-cases/get-note-use-case.js";
import { ListNotesUseCaseImpl } from "./domain/notes/use-cases/list-notes-use-case.js";
import { RemoveNoteUseCaseImpl } from "./domain/notes/use-cases/remove-note-use-case.js";

const authzDir = fileURLToPath(new URL("../authz", import.meta.url));

export interface Dependencies {
  logger: Logger;
  app: OpenAPIHono;
  close: () => Promise<void>;
}

export function createDependencies(config: AppConfig): Dependencies {
  // External
  const clock = { now: () => new Date() };
  const ids = { next: () => randomUUID() };
  const logger = pino({ level: config.logLevel });
  const auth = createAuth({
    jwksUrl: config.authJwksUrl,
    issuer: config.authIssuer,
    audience: config.authAudience,
    authzDir,
  });

  // Data
  const db = new PostgresDbSource({ databaseUrl: config.databaseUrl, logger });
  const notesRepo = new PostgresNotesRepo(db);

  // Domain
  const { assertCan } = auth;
  const create = new CreateNoteUseCaseImpl(notesRepo, clock, ids, assertCan);
  const list = new ListNotesUseCaseImpl(notesRepo, assertCan);
  const get = new GetNoteUseCaseImpl(notesRepo, assertCan);
  const remove = new RemoveNoteUseCaseImpl(notesRepo, get, assertCan);

  // App
  const server: HttpServer = new HonoHttpServer({
    logger,
    authentication: new BearerAuthenticationMiddleware(auth.verifyAccessToken),
    publicRoutes: [new HealthRoute(() => db.ping())],
    routes: [new NotesRoute({ create, list, get, remove })],
  });

  return { logger, app: server.app, close: () => db.close() };
}
