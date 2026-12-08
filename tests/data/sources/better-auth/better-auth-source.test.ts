import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import {
  decodeJwt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from "jose";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresBetterAuthSource } from "../../../../src/data/sources/better-auth/better-auth-source.js";
import { NodePgMigrationSource } from "../../../../src/data/sources/db/migration-source.js";
import { freshDatabase } from "../../../support/fresh-database.js";

const migrationsDir = fileURLToPath(
  new URL("../../../../migrations", import.meta.url),
);
const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const migratedDatabaseUrl = await freshDatabase();
await new NodePgMigrationSource({
  databaseUrl: migratedDatabaseUrl,
  dir: migrationsDir,
  logger: silentLogger,
}).run();
const emptyDatabaseUrl = await freshDatabase();

const baseUrl = "https://auth.apps.example.test";

const migratedPool = new pg.Pool({ connectionString: migratedDatabaseUrl });
const emptyPool = new pg.Pool({ connectionString: emptyDatabaseUrl });
afterAll(() => Promise.all([migratedPool.end(), emptyPool.end()]));

const options = {
  baseUrl,
  secret: "test-secret-that-is-at-least-32-characters-long",
  googleClientId: "google-client-id",
  googleClientSecret: "google-client-secret",
  cookieDomain: "apps.example.test",
};

const source = new PostgresBetterAuthSource({ ...options, pool: migratedPool });
const { defaultSystemUserId, requestedClientId } = PostgresBetterAuthSource;
const context = await source.auth.$context;
const tokenEndpoint = `${baseUrl}/api/auth/oauth2/token`;
const notesResource = "https://notes.apps.example.test";
const cliRedirectUri = "http://127.0.0.1:8765/callback";

async function sessionHeaders(userId: string): Promise<Headers> {
  const session = await context.internalAdapter.createSession(userId);
  const signature = await makeSignature(session.token, context.secret);
  const value = encodeURIComponent(`${session.token}.${signature}`);
  return new Headers({
    cookie: `${context.authCookies.sessionToken.name}=${value}`,
    origin: baseUrl,
  });
}

async function createUser(id: string): Promise<void> {
  await context.adapter.create({
    model: "user",
    data: {
      id,
      email: `${id}@example.test`,
      name: id,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    forceAllowId: true,
  });
}

function requestToken(form: Record<string, string>): Promise<Response> {
  return source.handler(
    new Request(tokenEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: baseUrl,
      },
      body: new URLSearchParams(form),
    }),
  );
}

function pkcePair() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

let systemHeaders: Headers;
let personId: string;

beforeAll(async () => {
  await createUser(defaultSystemUserId);
  personId = randomUUID();
  await createUser(personId);
  systemHeaders = await sessionHeaders(defaultSystemUserId);
  await source.auth.api.adminCreateOAuthResource({
    headers: systemHeaders,
    body: { identifier: notesResource, name: "notes" },
  });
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

  it("gets a session with its cookies but no set-auth-jwt header", async () => {
    await createUser("session-reader");
    const headers = await sessionHeaders("session-reader");

    const { session, setCookies } = await source.getSessionWithCookies(headers);
    const response = await source.handler(
      new Request(`${baseUrl}/api/auth/get-session`, { headers }),
    );

    expect(session?.user.id).toBe("session-reader");
    expect(setCookies).toEqual([]);
    expect(response.headers.get("set-auth-jwt")).toBeNull();
  });

  it("serves a JWKS from the migrated jwks table", async () => {
    const jwks = await source.getJwks();

    expect(jwks.keys).toEqual([
      expect.objectContaining({ kty: "OKP", crv: "Ed25519" }),
    ]);
  });

  it("refuses to create a resource for a user who is not the system user", async () => {
    await expect(
      source.auth.api.adminCreateOAuthResource({
        headers: await sessionHeaders(personId),
        body: { identifier: "https://other.apps.example.test" },
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("issues a resource-bound EdDSA JWT and a refresh token through code and PKCE", async () => {
    const client = await requestedClientId.run("insaeng-cli", () =>
      source.auth.api.adminCreateOAuthClient({
        headers: systemHeaders,
        body: {
          application_type: "native",
          token_endpoint_auth_method: "none",
          redirect_uris: [cliRedirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          scope: "openid offline_access",
          skip_consent: true,
          resources: [notesResource],
        },
      }),
    );
    const { verifier, challenge } = pkcePair();
    const query = new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: cliRedirectUri,
      scope: "openid offline_access",
      state: "state",
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: notesResource,
    });

    const authorize = await source.handler(
      new Request(`${baseUrl}/api/auth/oauth2/authorize?${query.toString()}`, {
        headers: await sessionHeaders(personId),
        redirect: "manual",
      }),
    );
    const code = new URL(
      authorize.headers.get("location") ?? "",
    ).searchParams.get("code");
    const response = await requestToken({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: cliRedirectUri,
      client_id: client.client_id,
      code_verifier: verifier,
      resource: notesResource,
    });
    const tokens = (await response.json()) as Record<string, string>;
    const claims = decodeJwt(tokens.access_token ?? "");

    expect(client.client_id).toBe("insaeng-cli");
    expect(response.status).toBe(200);
    expect(tokens.refresh_token).toEqual(expect.any(String));
    expect(decodeProtectedHeader(tokens.access_token ?? "")).toMatchObject({
      typ: "at+jwt",
      alg: "EdDSA",
    });
    expect(claims).toMatchObject({
      iss: baseUrl,
      sub: personId,
      client_id: "insaeng-cli",
    });
    expect(claims.aud).toContain(notesResource);
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(300);
  });

  it("issues a client-credentials JWT to a private_key_jwt client", async () => {
    const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
      crv: "Ed25519",
      extractable: true,
    });
    const jwk = {
      ...(await exportJWK(publicKey)),
      kid: "notes-1",
      alg: "EdDSA",
      use: "sig",
    };
    await requestedClientId.run("notes-service", () =>
      source.auth.api.adminCreateOAuthClient({
        headers: systemHeaders,
        body: {
          token_endpoint_auth_method: "private_key_jwt",
          jwks: { keys: [jwk] },
          grant_types: ["client_credentials"],
          client_credentials_scopes: ["service"],
          resources: [notesResource],
        },
      }),
    );
    const assertion = await new SignJWT()
      .setProtectedHeader({ alg: "EdDSA", kid: "notes-1" })
      .setIssuer("notes-service")
      .setSubject("notes-service")
      .setAudience(tokenEndpoint)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("60s")
      .sign(privateKey);

    const response = await requestToken({
      grant_type: "client_credentials",
      client_id: "notes-service",
      client_assertion_type:
        "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: assertion,
      resource: notesResource,
    });
    const tokens = (await response.json()) as Record<string, string>;
    const claims = decodeJwt(tokens.access_token ?? "");

    expect(response.status).toBe(200);
    expect(decodeProtectedHeader(tokens.access_token ?? "").typ).toBe("at+jwt");
    expect(claims).toMatchObject({
      client_id: "notes-service",
      aud: notesResource,
      scope: "service",
    });
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(300);
  });

  it("refuses requests while its tables are missing", async () => {
    const unmigrated = new PostgresBetterAuthSource({
      ...options,
      pool: emptyPool,
    });

    await expect(unmigrated.getSession(new Headers())).rejects.toThrow(
      "Database schema mismatch",
    );
  });
});
