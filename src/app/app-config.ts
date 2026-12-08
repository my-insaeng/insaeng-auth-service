import { z } from "zod";

const logLevels = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;

const nodeEnvs = ["development", "test", "production"] as const;

const envSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
  DATABASE_URL: z.url(),
  LOG_LEVEL: z.enum(logLevels).default("info"),
  NODE_ENV: z.enum(nodeEnvs).default("development"),
  AUTH_ISSUER: z.url(),
  AUTH_AUDIENCE: z.string().min(1),
  AUTH_JWKS_URL: z.url(),
  BASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  COOKIE_DOMAIN: z.string().min(1),
  BOOTSTRAP_ADMIN_EMAILS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((email) => email.trim())
        .filter((email) => email !== ""),
    ),
});

export interface AppConfig {
  port: number;
  databaseUrl: string;
  logLevel: (typeof logLevels)[number];
  nodeEnv: (typeof nodeEnvs)[number];
  authIssuer: string;
  authAudience: string;
  authJwksUrl: string;
  baseUrl: string;
  betterAuthSecret: string;
  googleClientId: string;
  googleClientSecret: string;
  cookieDomain: string;
  bootstrapAdminEmails: string[];
}

function formatIssues(error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.map(String).join(".") || "(root)";
    return `- ${path}: ${issue.message}`;
  });
  return ["Invalid config:", ...lines].join("\n");
}

export class EnvAppConfig implements AppConfig {
  readonly port: number;
  readonly databaseUrl: string;
  readonly logLevel: (typeof logLevels)[number];
  readonly nodeEnv: (typeof nodeEnvs)[number];
  readonly authIssuer: string;
  readonly authAudience: string;
  readonly authJwksUrl: string;
  readonly baseUrl: string;
  readonly betterAuthSecret: string;
  readonly googleClientId: string;
  readonly googleClientSecret: string;
  readonly cookieDomain: string;
  readonly bootstrapAdminEmails: string[];

  constructor(env: NodeJS.ProcessEnv) {
    const result = envSchema.safeParse(env);
    if (!result.success) {
      throw new Error(formatIssues(result.error), { cause: result.error });
    }
    const {
      PORT,
      DATABASE_URL,
      LOG_LEVEL,
      NODE_ENV,
      AUTH_ISSUER,
      AUTH_AUDIENCE,
      AUTH_JWKS_URL,
      BASE_URL,
      BETTER_AUTH_SECRET,
      GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET,
      COOKIE_DOMAIN,
      BOOTSTRAP_ADMIN_EMAILS,
    } = result.data;
    this.port = PORT;
    this.databaseUrl = DATABASE_URL;
    this.logLevel = LOG_LEVEL;
    this.nodeEnv = NODE_ENV;
    this.authIssuer = AUTH_ISSUER;
    this.authAudience = AUTH_AUDIENCE;
    this.authJwksUrl = AUTH_JWKS_URL;
    this.baseUrl = BASE_URL;
    this.betterAuthSecret = BETTER_AUTH_SECRET;
    this.googleClientId = GOOGLE_CLIENT_ID;
    this.googleClientSecret = GOOGLE_CLIENT_SECRET;
    this.cookieDomain = COOKIE_DOMAIN;
    this.bootstrapAdminEmails = BOOTSTRAP_ADMIN_EMAILS;
  }
}
