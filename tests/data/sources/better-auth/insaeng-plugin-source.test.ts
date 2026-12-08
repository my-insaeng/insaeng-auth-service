import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import { NodePgMigrationSource } from "../../../../src/data/sources/db/migration-source.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const silent = () => undefined;
const databaseUrl = await freshDatabase();
await new NodePgMigrationSource({
  databaseUrl,
  dir: fileURLToPath(new URL("../../../../migrations", import.meta.url)),
  logger: { info: silent, warn: silent, error: silent },
}).run();
const pool = new pg.Pool({ connectionString: databaseUrl });
afterAll(() => pool.end());

const baseUrl = "https://auth.apps.example.test";
const source = new PostgresBetterAuthSource({
  pool,
  baseUrl,
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
});
const { defaultSystemUserId, requestedClientId } = PostgresBetterAuthSource;
const context = await source.auth.$context;

describe("InsaengPluginSource", () => {
  it("creates a system user with no sign-in method", async () => {
    await source.systemSessionHeaders();

    const user = await source.findUserById(defaultSystemUserId);
    const accounts =
      await context.internalAdapter.findAccounts(defaultSystemUserId);

    expect(user).toMatchObject({ role: "insaeng-system" });
    expect(accounts).toEqual([]);
  });

  it("reuses the system session until it nears expiry", async () => {
    const first = await source.systemSessionHeaders();
    const second = await source.systemSessionHeaders();

    expect(second.get("cookie")).toBe(first.get("cookie"));
    await expect(source.getSession(first)).resolves.toMatchObject({
      user: { id: defaultSystemUserId },
    });
  });

  it("lets the system session manage OAuth resources and clients", async () => {
    const headers = await source.systemSessionHeaders();

    const resource = await source.auth.api.adminCreateOAuthResource({
      headers,
      body: { identifier: "https://notes.apps.example.test", name: "notes" },
    });
    const client = await requestedClientId.run("notes-web", () =>
      source.auth.api.adminCreateOAuthClient({
        headers,
        body: { redirect_uris: ["https://notes.apps.example.test/callback"] },
      }),
    );

    expect(resource).toMatchObject({
      identifier: "https://notes.apps.example.test",
    });
    expect(client.client_id).toBe("notes-web");
  });

  it("does not serve the system session over HTTP", async () => {
    const response = await source.handler(
      new Request(`${baseUrl}/api/auth/insaeng/system-session`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: baseUrl },
        body: "{}",
      }),
    );

    expect(response.status).toBe(404);
  });
});
