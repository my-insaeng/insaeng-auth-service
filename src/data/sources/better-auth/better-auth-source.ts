import { betterAuth } from "better-auth";
import { admin, jwt } from "better-auth/plugins";
import type pg from "pg";

const secondsPerDay = 60 * 60 * 24;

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

export interface BetterAuthSource {
  handler(request: Request): Promise<Response>;
  getSession(headers: Headers): Promise<BetterAuthSession | null>;
  getJwks(): Promise<BetterAuthJwks>;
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
}
