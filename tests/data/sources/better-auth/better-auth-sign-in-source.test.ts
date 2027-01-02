import { describe, expect, it } from "vitest";
import {
  BetterAuthFlow,
  migratedBetterAuth,
} from "../../../support/better-auth-flow.js";

const { instance, signIn } = await migratedBetterAuth();
const flow = new BetterAuthFlow(instance);

describe("PostgresBetterAuthSignInSource", () => {
  it("gets a session with its cookies", async () => {
    await flow.createUser("session-reader");
    const headers = await flow.sessionHeaders("session-reader");

    const { session, setCookies } = await signIn.getSessionWithCookies(headers);

    expect(session?.user.id).toBe("session-reader");
    expect(setCookies).toEqual([]);
  });

  it("keeps throwing a sign-in error other than a bad signature", async () => {
    await expect(
      signIn.signInSocial({
        provider: "github" as "google",
        callbackURL: "https://notes.apps.example.test/",
        errorCallbackURL: "https://notes.apps.example.test/",
      }),
    ).rejects.toMatchObject({
      status: "NOT_FOUND",
    });
  });
});
