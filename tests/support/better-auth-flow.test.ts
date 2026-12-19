import { beforeAll, describe, expect, it } from "vitest";
import { BetterAuthFlow, migratedBetterAuth } from "./better-auth-flow.js";

const { instance } = await migratedBetterAuth();
const flow = new BetterAuthFlow(instance);
const client = {
  clientId: "insaeng-cli",
  redirectUri: "http://127.0.0.1:8765/callback",
  resource: "https://notes.apps.example.test",
};

beforeAll(() => flow.registerPublicClient(client, "insaeng CLI"));

describe("BetterAuthFlow", () => {
  it("signs a user in through code and PKCE, then refreshes", async () => {
    const userId = await flow.createUser();

    const signedIn = await flow.signInWithPkce(userId, client);
    const refreshed = await flow.refresh(
      signedIn.body.refresh_token ?? "",
      client,
    );

    expect(signedIn.status).toBe(200);
    expect(signedIn.body.refresh_token).toEqual(expect.any(String));
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.refresh_token).not.toBe(signedIn.body.refresh_token);
  });

  it("refuses an unknown refresh token", async () => {
    await expect(flow.refresh("unknown", client)).resolves.toMatchObject({
      status: 400,
      body: { error: "invalid_grant" },
    });
  });
});
