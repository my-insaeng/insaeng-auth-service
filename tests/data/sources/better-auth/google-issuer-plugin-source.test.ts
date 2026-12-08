import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";
import { afterAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import { PostgresPrincipalRolesSource } from "../../../../src/data/sources/db/principal-roles-source.js";
import { PostgresDbSource } from "../../../../src/data/sources/db/db-source.js";
import {
  flowBaseUrl,
  migratedPool,
} from "../../../support/better-auth-flow.js";

const googleClientId = "google-client-id";
const appUrl = "https://notes.apps.example.test/";

const issuerKey = await generateKeyPair("RS256");
const strangerKey = await generateKeyPair("RS256");
const issuerJwk: JWK = {
  ...(await exportJWK(issuerKey.publicKey)),
  kid: "issuer-key",
  alg: "RS256",
};

const issued = { email: "", signingKey: issuerKey.privateKey };

const stubIssuer = createServer((request, response) => {
  const respond = (body: unknown) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(body));
  };
  switch (request.url) {
    case "/default/.well-known/openid-configuration":
      respond({
        issuer: issuerUrl,
        authorization_endpoint: `${issuerUrl}/authorize`,
        token_endpoint: `${issuerUrl}/token`,
        jwks_uri: `${issuerUrl}/jwks`,
      });
      return;
    case "/default/jwks":
      respond({ keys: [issuerJwk] });
      return;
    case "/default/token":
      void new SignJWT({ email: issued.email, email_verified: true })
        .setProtectedHeader({ alg: "RS256", kid: "issuer-key" })
        .setSubject(issued.email)
        .setIssuer(issuerUrl)
        .setAudience(googleClientId)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(issued.signingKey)
        .then((idToken) => {
          respond({
            access_token: "stub-access-token",
            id_token: idToken,
            token_type: "Bearer",
            expires_in: 3600,
          });
        });
      return;
    default:
      response.statusCode = 404;
      response.end();
  }
});
await new Promise<void>((resolve) => {
  stubIssuer.listen(0, "127.0.0.1", resolve);
});
afterAll(() => {
  stubIssuer.close();
});
const issuerUrl = `http://127.0.0.1:${(stubIssuer.address() as AddressInfo).port.toString()}/default`;

const pool = await migratedPool();
const source = new PostgresBetterAuthSource({
  pool,
  principalRoles: new PostgresPrincipalRolesSource(
    new PostgresDbSource({ pool }),
  ),
  baseUrl: flowBaseUrl,
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId,
  googleClientSecret: "google-client-secret",
  googleIssuerUrl: issuerUrl,
  cookieDomain: "apps.example.test",
});

async function startSignIn() {
  const started = await source.signInSocial({
    provider: "google",
    callbackURL: appUrl,
    errorCallbackURL: appUrl,
  });
  return { url: new URL(started?.url ?? ""), setCookies: started?.setCookies };
}

async function signInAs(email: string): Promise<Response> {
  issued.email = email;
  const { url, setCookies } = await startSignIn();
  const callbackQuery = new URLSearchParams({
    code: "stub-code",
    state: url.searchParams.get("state") ?? "",
  });
  return source.handler(
    new Request(
      `${flowBaseUrl}/api/auth/callback/google?${callbackQuery.toString()}`,
      {
        headers: {
          cookie: (setCookies ?? [])
            .map((setCookie) => setCookie.split(";")[0])
            .join("; "),
          "sec-fetch-mode": "navigate",
        },
        redirect: "manual",
      },
    ),
  );
}

describe("GoogleIssuerPluginSource", () => {
  it("starts Google sign-in at the issuer's authorize endpoint", async () => {
    const { url } = await startSignIn();

    expect(`${url.origin}${url.pathname}`).toBe(`${issuerUrl}/authorize`);
    expect(url.searchParams.get("client_id")).toBe(googleClientId);
    expect(url.searchParams.get("redirect_uri")).toBe(
      `${flowBaseUrl}/api/auth/callback/google`,
    );
  });

  it("signs in the user from the issuer's id token on the Google callback", async () => {
    const email = `${randomUUID()}@example.test`;

    const callback = await signInAs(email);

    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe(appUrl);
    expect(callback.headers.getSetCookie().join()).toMatch(/session_token=/);
    await expect(source.findUserByEmail(email)).resolves.toMatchObject({
      email,
    });
  });

  it("refuses an id token the issuer did not sign", async () => {
    const email = `${randomUUID()}@example.test`;
    issued.signingKey = strangerKey.privateKey;

    const callback = await signInAs(email);
    issued.signingKey = issuerKey.privateKey;

    expect(callback.headers.get("location")).toContain(
      "error=unable_to_get_user_info",
    );
    await expect(source.findUserByEmail(email)).resolves.toBeNull();
  });
});
