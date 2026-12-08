import { betterAuth } from "better-auth";
import { admin, jwt } from "better-auth/plugins";
import pg from "pg";

const secondsPerDay = 60 * 60 * 24;

export interface BetterAuthSourceLogger {
  warn(obj: object, msg: string): void;
}

export interface BetterAuthSourceOptions {
  baseUrl: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
  cookieDomain: string;
  databaseUrl: string;
  logger: BetterAuthSourceLogger;
  validateSchema?: boolean;
}

interface BetterAuthConfig {
  pool: pg.Pool;
  baseUrl: string;
  secret: string;
  googleClientId: string;
  googleClientSecret: string;
  cookieDomain: string;
  validateSchema: boolean;
}

function createBetterAuth(config: BetterAuthConfig) {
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
      database: { validateSchema: config.validateSchema },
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
  close(): Promise<void>;
}

export class PostgresBetterAuthSource implements BetterAuthSource {
  readonly auth: BetterAuth;
  private readonly pool: pg.Pool;

  constructor({
    databaseUrl,
    logger,
    validateSchema = true,
    ...config
  }: BetterAuthSourceOptions) {
    this.pool = new pg.Pool({ connectionString: databaseUrl });
    this.pool.on("error", (err) => {
      logger.warn({ err }, "idle better-auth database client failed");
    });
    this.auth = createBetterAuth({
      pool: this.pool,
      validateSchema,
      ...config,
    });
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

  close(): Promise<void> {
    return this.pool.end();
  }
}
