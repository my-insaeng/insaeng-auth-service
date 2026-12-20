import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import { UnsecuredJWT } from "jose";
import pg from "pg";
import { afterAll, vi } from "vitest";
import { PostgresBetterAuthHttpSource } from "../../src/data/sources/better-auth/better-auth-http-source.js";
import {
  type BetterAuthInstanceSource,
  PostgresBetterAuthInstanceSource,
  type PostgresBetterAuthInstanceSourceOptions,
} from "../../src/data/sources/better-auth/better-auth-instance-source.js";
import { PostgresBetterAuthDevicesSource } from "../../src/data/sources/better-auth/better-auth-devices-source.js";
import { PostgresBetterAuthKeysSource } from "../../src/data/sources/better-auth/better-auth-keys-source.js";
import { PostgresBetterAuthRegistrySource } from "../../src/data/sources/better-auth/better-auth-registry-source.js";
import { PostgresBetterAuthSignInSource } from "../../src/data/sources/better-auth/better-auth-sign-in-source.js";
import { PostgresBetterAuthTokenSignerSource } from "../../src/data/sources/better-auth/better-auth-token-signer-source.js";
import { PostgresBetterAuthUsersSource } from "../../src/data/sources/better-auth/better-auth-users-source.js";
import { PostgresPrincipalRolesSource } from "../../src/data/sources/db/principal-roles-source.js";
import { PostgresDbSource } from "../../src/data/sources/db/db-source.js";
import { NodePgMigrationSource } from "../../src/data/sources/db/migration-source.js";
import { freshDatabase } from "./fresh-database.js";

export const flowBaseUrl = "https://auth.apps.example.test";

const migrationsDir = fileURLToPath(
  new URL("../../migrations", import.meta.url),
);
const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export async function migratedPool(): Promise<pg.Pool> {
  const databaseUrl = await freshDatabase();
  await new NodePgMigrationSource({
    databaseUrl,
    dir: migrationsDir,
    logger: silentLogger,
  }).run();
  const pool = new pg.Pool({ connectionString: databaseUrl });
  afterAll(() => pool.end());
  return pool;
}

export interface BetterAuthSources {
  instance: PostgresBetterAuthInstanceSource;
  signIn: PostgresBetterAuthSignInSource;
  users: PostgresBetterAuthUsersSource;
  devices: PostgresBetterAuthDevicesSource;
  registry: PostgresBetterAuthRegistrySource;
  http: PostgresBetterAuthHttpSource;
  keys: PostgresBetterAuthKeysSource;
  signer: PostgresBetterAuthTokenSignerSource;
}

export function betterAuthSources(
  options: PostgresBetterAuthInstanceSourceOptions,
): BetterAuthSources {
  const instance = new PostgresBetterAuthInstanceSource(options);
  return {
    instance,
    signIn: new PostgresBetterAuthSignInSource(instance),
    users: new PostgresBetterAuthUsersSource(instance),
    devices: new PostgresBetterAuthDevicesSource(instance),
    registry: new PostgresBetterAuthRegistrySource(instance),
    http: new PostgresBetterAuthHttpSource(instance),
    keys: new PostgresBetterAuthKeysSource(instance),
    signer: new PostgresBetterAuthTokenSignerSource(instance),
  };
}

export async function migratedBetterAuth(
  pool?: pg.Pool,
): Promise<BetterAuthSources> {
  const sourcePool = pool ?? (await migratedPool());
  return betterAuthSources({
    pool: sourcePool,
    principalRoles: new PostgresPrincipalRolesSource(
      new PostgresDbSource({ pool: sourcePool }),
    ),
    baseUrl: flowBaseUrl,
    secret: "test-secret-that-is-at-least-32-characters-long",
    googleClientId: "google-client-id",
    googleClientSecret: "google-client-secret",
    cookieDomain: "apps.example.test",
  });
}

export interface PublicFlowClient {
  clientId: string;
  redirectUri: string;
  resource: string;
}

export interface TokenResponse {
  status: number;
  body: Record<string, string>;
}

export interface PkceAuthorization {
  query: URLSearchParams;
  verifier: string;
}

export function pkceAuthorization(client: PublicFlowClient): PkceAuthorization {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: client.redirectUri,
    scope: "openid offline_access",
    state: "state",
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: client.resource,
  });
  return { query, verifier };
}

const googleTokenEndpoint = "https://oauth2.googleapis.com/token";

function googleIdToken(email: string): string {
  return new UnsecuredJWT({ sub: email, email, email_verified: true })
    .setIssuer("https://accounts.google.com")
    .setAudience("google-client-id")
    .setIssuedAt()
    .setExpirationTime("5m")
    .encode();
}

export class BetterAuthFlow {
  private readonly http: PostgresBetterAuthHttpSource;

  constructor(private readonly instance: BetterAuthInstanceSource) {
    this.http = new PostgresBetterAuthHttpSource(instance);
  }

  async sessionHeaders(userId: string): Promise<Headers> {
    const context = await this.instance.auth.$context;
    const session = await context.internalAdapter.createSession(userId);
    const signature = await makeSignature(session.token, context.secret);
    const value = encodeURIComponent(`${session.token}.${signature}`);
    return new Headers({
      cookie: `${context.authCookies.sessionToken.name}=${value}`,
      origin: flowBaseUrl,
    });
  }

  async createUser(id: string = randomUUID()): Promise<string> {
    const { adapter } = await this.instance.auth.$context;
    await adapter.create({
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
    return id;
  }

  async registerPublicClient(
    client: PublicFlowClient,
    name: string,
  ): Promise<void> {
    const { defaultSystemUserId, requestedClientId } =
      PostgresBetterAuthInstanceSource;
    await this.createUser(defaultSystemUserId);
    const headers = await this.sessionHeaders(defaultSystemUserId);
    await this.instance.auth.api.adminCreateOAuthResource({
      headers,
      body: { identifier: client.resource },
    });
    await requestedClientId.run(client.clientId, () =>
      this.instance.auth.api.adminCreateOAuthClient({
        headers,
        body: {
          client_name: name,
          application_type: "native",
          token_endpoint_auth_method: "none",
          redirect_uris: [client.redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          scope: "openid offline_access",
          skip_consent: true,
          resources: [client.resource],
        },
      }),
    );
  }

  async requestToken(form: Record<string, string>): Promise<TokenResponse> {
    const response = await this.http.handler(
      new Request(`${flowBaseUrl}/api/auth/oauth2/token`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: flowBaseUrl,
        },
        body: new URLSearchParams(form),
      }),
    );
    return {
      status: response.status,
      body: (await response.json()) as Record<string, string>,
    };
  }

  async completeGoogleSignIn(
    googleSignInUrl: string,
    setCookies: readonly string[],
    send: (request: Request) => Response | Promise<Response>,
    email = `${randomUUID()}@example.test`,
  ): Promise<Response> {
    const state = new URL(googleSignInUrl).searchParams.get("state") ?? "";
    const cookie = setCookies.map((setCookie) => setCookie.split(";")[0]);
    const realFetch = globalThis.fetch;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) =>
        (input instanceof Request ? input.url : input.toString()) ===
        googleTokenEndpoint
          ? Promise.resolve(
              Response.json({
                access_token: "google-access-token",
                id_token: googleIdToken(email),
                token_type: "Bearer",
                expires_in: 3600,
              }),
            )
          : realFetch(input, init),
      );
    try {
      return await send(
        new Request(
          `${flowBaseUrl}/api/auth/callback/google?${new URLSearchParams({ code: "google-code", state }).toString()}`,
          {
            headers: {
              cookie: cookie.join("; "),
              "sec-fetch-mode": "navigate",
            },
            redirect: "manual",
          },
        ),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  }

  exchangeCode(
    code: string,
    { verifier }: PkceAuthorization,
    client: PublicFlowClient,
    clientAuth: Record<string, string> = {},
  ): Promise<TokenResponse> {
    return this.requestToken({
      grant_type: "authorization_code",
      code,
      redirect_uri: client.redirectUri,
      client_id: client.clientId,
      code_verifier: verifier,
      resource: client.resource,
      ...clientAuth,
    });
  }

  async signInWithPkce(
    userId: string,
    client: PublicFlowClient,
    clientAuth: Record<string, string> = {},
  ): Promise<TokenResponse> {
    const authorization = pkceAuthorization(client);
    const authorize = await this.http.handler(
      new Request(
        `${flowBaseUrl}/api/auth/oauth2/authorize?${authorization.query.toString()}`,
        { headers: await this.sessionHeaders(userId), redirect: "manual" },
      ),
    );
    const code = new URL(
      authorize.headers.get("location") ?? "",
    ).searchParams.get("code");
    return this.exchangeCode(code ?? "", authorization, client, clientAuth);
  }

  refresh(
    refreshToken: string,
    client: PublicFlowClient,
    clientAuth: Record<string, string> = {},
  ): Promise<TokenResponse> {
    return this.requestToken({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: client.clientId,
      resource: client.resource,
      ...clientAuth,
    });
  }
}
