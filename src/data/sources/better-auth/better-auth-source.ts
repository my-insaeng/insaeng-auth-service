import { betterAuth } from "better-auth";
import { admin, jwt, type UserWithRole } from "better-auth/plugins";
import type pg from "pg";

const secondsPerDay = 60 * 60 * 24;
const userPageSize = 100;

export interface BetterAuthSourceOptions {
  pool: pg.Pool;
  baseUrl: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
  cookieDomain: string;
  validateSchema?: boolean;
}

function createBetterAuth(config: BetterAuthSourceOptions) {
  return betterAuth({
    baseURL: config.baseUrl,
    secret: config.secret,
    database: config.pool,
    telemetry: { enabled: false },
    socialProviders: {
      google: {
        clientId: config.googleClientId,
        clientSecret: config.googleClientSecret,
      },
    },
    session: {
      expiresIn: 7 * secondsPerDay,
      updateAge: secondsPerDay,
    },
    advanced: {
      useSecureCookies: true,
      crossSubDomainCookies: { enabled: true, domain: config.cookieDomain },
      defaultCookieAttributes: {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
      },
      database: { validateSchema: config.validateSchema ?? true },
    },
    plugins: [
      admin(),
      jwt({
        jwks: {
          keyPairConfig: { alg: "EdDSA", crv: "Ed25519" },
          rotationInterval: 90 * secondsPerDay,
          gracePeriod: 30 * secondsPerDay,
        },
        jwt: { issuer: config.baseUrl },
      }),
    ],
  });
}

export type BetterAuth = ReturnType<typeof createBetterAuth>;
export type BetterAuthSession = NonNullable<
  Awaited<ReturnType<BetterAuth["api"]["getSession"]>>
>;
export type BetterAuthJwks = Awaited<ReturnType<BetterAuth["api"]["getJwks"]>>;
export type BetterAuthUser = UserWithRole;
export type BetterAuthUserChanges = Partial<
  Pick<BetterAuthUser, "role" | "banned" | "banReason" | "banExpires">
>;

export interface BetterAuthSource {
  handler(request: Request): Promise<Response>;
  getSession(headers: Headers): Promise<BetterAuthSession | null>;
  getJwks(): Promise<BetterAuthJwks>;
  findUserByEmail(email: string): Promise<BetterAuthUser | null>;
  findUserById(id: string): Promise<BetterAuthUser | null>;
  listUsers(): Promise<BetterAuthUser[]>;
  updateUser(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<BetterAuthUser | null>;
  deleteUserSessions(userId: string): Promise<void>;
}

export class PostgresBetterAuthSource implements BetterAuthSource {
  readonly auth: BetterAuth;

  constructor(options: BetterAuthSourceOptions) {
    this.auth = createBetterAuth(options);
  }

  handler(request: Request): Promise<Response> {
    return this.auth.handler(request);
  }

  getSession(headers: Headers): Promise<BetterAuthSession | null> {
    return this.auth.api.getSession({ headers });
  }

  getJwks(): Promise<BetterAuthJwks> {
    return this.auth.api.getJwks();
  }

  async findUserByEmail(email: string): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    const found = await internalAdapter.findUserByEmail(email);
    return found === null ? null : (found.user as BetterAuthUser);
  }

  async findUserById(id: string): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    return (await internalAdapter.findUserById(id)) as BetterAuthUser | null;
  }

  async listUsers(): Promise<BetterAuthUser[]> {
    const { internalAdapter } = await this.auth.$context;
    const users: BetterAuthUser[] = [];
    for (;;) {
      const page = (await internalAdapter.listUsers(
        userPageSize,
        users.length,
        { field: "id", direction: "asc" },
      )) as BetterAuthUser[];
      users.push(...page);
      if (page.length < userPageSize) {
        return users;
      }
    }
  }

  async updateUser(
    id: string,
    changes: BetterAuthUserChanges,
  ): Promise<BetterAuthUser | null> {
    const { internalAdapter } = await this.auth.$context;
    return (await internalAdapter.updateUser(
      id,
      changes,
    )) as BetterAuthUser | null;
  }

  async deleteUserSessions(userId: string): Promise<void> {
    const { internalAdapter } = await this.auth.$context;
    await internalAdapter.deleteUserSessions(userId);
  }
}
