import pg from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { main } from "../src/main.js";
import { freshDatabase } from "./support/fresh-database.js";

const databaseUrl = await freshDatabase();

describe("main", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("serves readiness from the database and ends the pool on stop", async () => {
    const end = vi.spyOn(pg.Pool.prototype, "end");

    const service = await main({
      DATABASE_URL: databaseUrl,
      AUTH_ISSUER: "https://auth.insaeng.test",
      AUTH_AUDIENCE: "insaeng-service-template",
      AUTH_JWKS_URL: "https://auth.insaeng.test/.well-known/jwks.json",
      PORT: "0",
      LOG_LEVEL: "silent",
    });
    const response = await fetch(
      `http://localhost:${String(service.port)}/readyz`,
    );

    expect(response.status).toBe(200);
    await expect(service.stop()).resolves.toBeUndefined();
    expect(end).toHaveBeenCalledOnce();
    expect(end.mock.contexts[0]).toMatchObject({ ended: true });
  });

  it("rejects when the config is invalid", async () => {
    await expect(main({ PORT: "0", LOG_LEVEL: "silent" })).rejects.toThrow(
      "Invalid config",
    );
  });
});
