import { describe, expect, it } from "vitest";
import { migratedBetterAuth } from "../../../support/better-auth-flow.js";

const { instance, registry } = await migratedBetterAuth();

describe("PostgresBetterAuthRegistrySource", () => {
  it("creates a new system session for an admin call after the last one is deleted", async () => {
    const last = await instance.auth.api.getSession({
      headers: await registry.systemSessionHeaders(),
    });
    const { internalAdapter } = await instance.auth.$context;
    await internalAdapter.deleteSession(last?.session.token ?? "");

    await expect(registry.listOAuthResources()).resolves.toEqual(
      expect.any(Array),
    );
  });
});
