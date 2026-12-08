import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeSignature } from "better-auth/crypto";
import pg from "pg";
import { afterAll } from "vitest";
import { PostgresBetterAuthSource } from "../../src/data/sources/better-auth/better-auth-source.js";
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

export async function migratedBetterAuthSource(
  pool?: pg.Pool,
): Promise<PostgresBetterAuthSource> {
  return new PostgresBetterAuthSource({
    pool: pool ?? (await migratedPool()),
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

export class BetterAuthFlow {
  constructor(private readonly source: PostgresBetterAuthSource) {}

  async sessionHeaders(userId: string): Promise<Headers> {
    const context = await this.source.auth.$context;
    const session = await context.internalAdapter.createSession(userId);
    const signature = await makeSignature(session.token, context.secret);
    const value = encodeURIComponent(`${session.token}.${signature}`);
    return new Headers({
      cookie: `${context.authCookies.sessionToken.name}=${value}`,
      origin: flowBaseUrl,
    });
  }

  async createUser(id: string = randomUUID()): Promise<string> {
    const { adapter } = await this.source.auth.$context;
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
    const { defaultSystemUserId, requestedClientId } = PostgresBetterAuthSource;
    await this.createUser(defaultSystemUserId);
    const headers = await this.sessionHeaders(defaultSystemUserId);
    await this.source.auth.api.adminCreateOAuthResource({
      headers,
      body: { identifier: client.resource },
    });
    await requestedClientId.run(client.clientId, () =>
      this.source.auth.api.adminCreateOAuthClient({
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
    const response = await this.source.handler(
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

  async signInWithPkce(
    userId: string,
    client: PublicFlowClient,
    clientAuth: Record<string, string> = {},
  ): Promise<TokenResponse> {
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
    const authorize = await this.source.handler(
      new Request(
        `${flowBaseUrl}/api/auth/oauth2/authorize?${query.toString()}`,
        { headers: await this.sessionHeaders(userId), redirect: "manual" },
      ),
    );
    const code = new URL(
      authorize.headers.get("location") ?? "",
    ).searchParams.get("code");
    return this.requestToken({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: client.redirectUri,
      client_id: client.clientId,
      code_verifier: verifier,
      resource: client.resource,
      ...clientAuth,
    });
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
