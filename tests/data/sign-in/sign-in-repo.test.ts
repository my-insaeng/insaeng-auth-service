import { beforeAll, describe, expect, it } from "vitest";
import { BetterAuthSignInRepo } from "../../../src/data/sign-in/sign-in-repo.js";
import {
  InvalidAuthorizationQuery,
  type SignInStart,
} from "../../../src/domain/sign-in/sign-in-entity.js";
import {
  BetterAuthFlow,
  flowBaseUrl,
  type BetterAuthSources,
  migratedBetterAuth,
  pkceAuthorization,
} from "../../support/better-auth-flow.js";

const cli = {
  clientId: "insaeng-cli",
  redirectUri: "http://127.0.0.1:8765/callback",
  resource: "https://notes.apps.example.test",
};

let sources: BetterAuthSources;
let repo: BetterAuthSignInRepo;

beforeAll(async () => {
  sources = await migratedBetterAuth();
  await new BetterAuthFlow(sources.instance).registerPublicClient(
    cli,
    "insaeng CLI",
  );
  repo = new BetterAuthSignInRepo(sources.source);
});

async function signedLoginQuery(): Promise<URLSearchParams> {
  const authorize = await sources.http.handler(
    new Request(
      `${flowBaseUrl}/api/auth/oauth2/authorize?${pkceAuthorization(cli).query.toString()}`,
      { redirect: "manual" },
    ),
  );
  return new URL(authorize.headers.get("location") ?? "", flowBaseUrl)
    .searchParams;
}

function googleStart(oauthQuery: URLSearchParams): SignInStart {
  return {
    provider: "google",
    callbackUrl: "https://notes.apps.example.test/",
    errorCallbackUrl: "https://notes.apps.example.test/",
    oauthQuery: oauthQuery.toString(),
  };
}

describe("BetterAuthSignInRepo", () => {
  it("starts Google sign-in with its state cookie for a signed authorization query", async () => {
    const redirect = await repo.start(googleStart(await signedLoginQuery()));

    expect(new URL(redirect.location).origin).toBe(
      "https://accounts.google.com",
    );
    expect(redirect.setCookies).toEqual([
      expect.stringContaining("better-auth.state="),
    ]);
  });

  it("refuses a tampered authorization query", async () => {
    const query = await signedLoginQuery();
    query.set("scope", "openid offline_access email");

    await expect(repo.start(googleStart(query))).rejects.toBeInstanceOf(
      InvalidAuthorizationQuery,
    );
  });
});
