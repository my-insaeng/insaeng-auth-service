import { beforeAll, describe, expect, it, vi } from "vitest";
import { BetterAuthSignInRepo } from "../../../src/data/sign-in/sign-in-repo.js";
import type { BetterAuthSignInSource } from "../../../src/data/sources/better-auth/better-auth-sign-in-source.js";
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
  repo = new BetterAuthSignInRepo(sources.signIn);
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

function googleStart(resumeQuery: string | undefined): SignInStart {
  return {
    provider: "google",
    callbackUrl: "https://notes.apps.example.test/",
    errorCallbackUrl: "https://notes.apps.example.test/",
    resumeQuery,
  };
}

describe("BetterAuthSignInRepo", () => {
  it("starts Google sign-in with its state cookie for a signed authorization query", async () => {
    const redirect = await repo.start(
      googleStart((await signedLoginQuery()).toString()),
    );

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

    await expect(
      repo.start(googleStart(query.toString())),
    ).rejects.toBeInstanceOf(InvalidAuthorizationQuery);
  });

  it.each([
    {
      name: "resumes a signed query, less the redirect",
      resumeQuery:
        "?client_id=notes&redirect=https%3A%2F%2Fnotes.apps.example.test%2F&ba_param=client_id&ba_param=exp&exp=1&sig=a%2Bb%3D",
      oauthQuery:
        "client_id=notes&ba_param=client_id&ba_param=exp&exp=1&sig=a%2Bb%3D",
    },
    {
      name: "ignores an unsigned query",
      resumeQuery: "?client_id=notes&response_type=code",
      oauthQuery: undefined,
    },
    {
      name: "ignores an empty query",
      resumeQuery: "",
      oauthQuery: undefined,
    },
    {
      name: "ignores a missing query",
      resumeQuery: undefined,
      oauthQuery: undefined,
    },
  ])("$name", async ({ resumeQuery, oauthQuery }) => {
    const signInSocial = vi.fn<BetterAuthSignInSource["signInSocial"]>(() =>
      Promise.resolve({ url: "https://accounts.google.com/", setCookies: [] }),
    );

    await new BetterAuthSignInRepo({
      signInSocial,
      getSessionWithCookies: () =>
        Promise.resolve({ session: null, setCookies: [] }),
    }).start(googleStart(resumeQuery));

    expect(signInSocial).toHaveBeenCalledExactlyOnceWith({
      provider: "google",
      callbackURL: "https://notes.apps.example.test/",
      errorCallbackURL: "https://notes.apps.example.test/",
      oauth_query: oauthQuery,
    });
  });
});
