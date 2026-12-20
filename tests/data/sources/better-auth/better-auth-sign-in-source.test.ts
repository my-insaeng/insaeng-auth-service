import { beforeAll, describe, expect, it } from "vitest";
import {
  BetterAuthFlow,
  flowBaseUrl,
  migratedBetterAuth,
  pkceAuthorization,
} from "../../../support/better-auth-flow.js";

const { instance, signIn, http } = await migratedBetterAuth();
const flow = new BetterAuthFlow(instance);
const cli = {
  clientId: "insaeng-cli",
  redirectUri: "http://127.0.0.1:8765/callback",
  resource: "https://notes.apps.example.test",
};

beforeAll(() => flow.registerPublicClient(cli, "insaeng CLI"));

async function signedLoginQuery(): Promise<URLSearchParams> {
  const authorize = await http.handler(
    new Request(
      `${flowBaseUrl}/api/auth/oauth2/authorize?${pkceAuthorization(cli).query.toString()}`,
      { redirect: "manual" },
    ),
  );
  return new URL(authorize.headers.get("location") ?? "", flowBaseUrl)
    .searchParams;
}

function googleSignIn(oauthQuery: URLSearchParams) {
  return {
    provider: "google" as const,
    callbackURL: "https://notes.apps.example.test/",
    errorCallbackURL: "https://notes.apps.example.test/",
    oauth_query: oauthQuery.toString(),
  };
}

describe("PostgresBetterAuthSignInSource", () => {
  it("gets a session with its cookies but no set-auth-jwt header", async () => {
    await flow.createUser("session-reader");
    const headers = await flow.sessionHeaders("session-reader");

    const { session, setCookies } = await signIn.getSessionWithCookies(headers);
    const response = await http.handler(
      new Request(`${flowBaseUrl}/api/auth/get-session`, { headers }),
    );

    expect(session?.user.id).toBe("session-reader");
    expect(setCookies).toEqual([]);
    expect(response.headers.get("set-auth-jwt")).toBeNull();
  });

  it("starts Google sign-in for a signed authorization query", async () => {
    const started = await signIn.signInSocial(
      googleSignIn(await signedLoginQuery()),
    );

    expect(new URL(started?.url ?? "").origin).toBe(
      "https://accounts.google.com",
    );
  });

  it("starts no sign-in for a tampered authorization query", async () => {
    const query = await signedLoginQuery();
    query.set("scope", "openid offline_access email");

    await expect(signIn.signInSocial(googleSignIn(query))).resolves.toBeNull();
  });

  it("keeps throwing a sign-in error other than a bad signature", async () => {
    const started = {
      ...googleSignIn(await signedLoginQuery()),
      provider: "github" as "google",
    };

    await expect(signIn.signInSocial(started)).rejects.toMatchObject({
      status: "NOT_FOUND",
    });
  });
});
