import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const databaseUrl = await freshDatabase();
const baseUrl = "https://auth.apps.example.test";

const pool = new pg.Pool({ connectionString: databaseUrl });
afterAll(() => pool.end());

const options = {
  pool,
  baseUrl,
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
};

const source = new PostgresBetterAuthSource({
  ...options,
  validateSchema: false,
});

describe("PostgresBetterAuthSource", () => {
  it("answers the ok route through its handler", async () => {
    const response = await source.handler(
      new Request(`${baseUrl}/api/auth/ok`),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("finds no session for a request without a session cookie", async () => {
    await expect(source.getSession(new Headers())).resolves.toBeNull();
  });

  it("refuses requests while its tables are missing by default", async () => {
    const validating = new PostgresBetterAuthSource(options);

    await expect(validating.getSession(new Headers())).rejects.toThrow(
      "Database schema mismatch",
    );
  });
});
