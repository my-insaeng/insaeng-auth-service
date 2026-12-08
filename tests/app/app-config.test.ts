import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { EnvAppConfig } from "../../src/app/app-config.js";

const databaseUrl = "postgres://app:secret@localhost:5432/app";
const authIssuer = "https://auth.insaeng.test";
const authAudience = "insaeng-service-template";
const authJwksUrl = "https://auth.insaeng.test/.well-known/jwks.json";
const baseUrl = "https://auth.apps.insaeng.test";
const betterAuthSecret = "test-secret-that-is-at-least-32-characters-long";
const googleClientId = "google-client-id";
const googleClientSecret = "google-client-secret";
const cookieDomain = "apps.insaeng.test";

const requiredEnv = {
  DATABASE_URL: databaseUrl,
  AUTH_ISSUER: authIssuer,
  AUTH_AUDIENCE: authAudience,
  AUTH_JWKS_URL: authJwksUrl,
  BASE_URL: baseUrl,
  BETTER_AUTH_SECRET: betterAuthSecret,
  GOOGLE_CLIENT_ID: googleClientId,
  GOOGLE_CLIENT_SECRET: googleClientSecret,
  COOKIE_DOMAIN: cookieDomain,
};

const authFields = {
  authIssuer,
  authAudience,
  authJwksUrl,
  baseUrl,
  betterAuthSecret,
  googleClientId,
  googleClientSecret,
  cookieDomain,
};

function thrown(env: NodeJS.ProcessEnv): Error {
  try {
    new EnvAppConfig(env);
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
    throw error;
  }
  throw new Error("expected EnvAppConfig to throw");
}

function errorMessage(env: NodeJS.ProcessEnv): string {
  return thrown(env).message;
}

describe("EnvAppConfig", () => {
  it("returns every field from valid input", () => {
    expect(
      new EnvAppConfig({
        ...requiredEnv,
        PORT: "8080",
        LOG_LEVEL: "debug",
        NODE_ENV: "production",
      }),
    ).toEqual({
      port: 8080,
      databaseUrl,
      logLevel: "debug",
      nodeEnv: "production",
      ...authFields,
      bootstrapAdminEmails: [],
    });
  });

  it("applies defaults for the optional keys", () => {
    expect(new EnvAppConfig(requiredEnv)).toEqual({
      port: 3000,
      databaseUrl,
      logLevel: "info",
      nodeEnv: "development",
      ...authFields,
      bootstrapAdminEmails: [],
    });
  });

  it("coerces PORT to an integer", () => {
    const config = new EnvAppConfig({
      ...requiredEnv,
      PORT: "4000",
    });

    expect(config.port).toBe(4000);
  });

  it("splits BOOTSTRAP_ADMIN_EMAILS on commas, trimming and dropping empty entries", () => {
    const config = new EnvAppConfig({
      ...requiredEnv,
      BOOTSTRAP_ADMIN_EMAILS: " alice@example.com, ,Bob@Example.com ,",
    });

    expect(config.bootstrapAdminEmails).toEqual([
      "alice@example.com",
      "Bob@Example.com",
    ]);
  });

  it("reads an empty BOOTSTRAP_ADMIN_EMAILS as no emails", () => {
    expect(
      new EnvAppConfig({ ...requiredEnv, BOOTSTRAP_ADMIN_EMAILS: "" })
        .bootstrapAdminEmails,
    ).toEqual([]);
  });

  it.each(["abc", "3000.5", "-1", "65536"])("rejects PORT %s", (port) => {
    expect(errorMessage({ ...requiredEnv, PORT: port })).toMatch(/^- PORT: /m);
  });

  it("ignores unrelated variables", () => {
    expect(
      new EnvAppConfig({ ...requiredEnv, HOME: "/root" }),
    ).not.toHaveProperty("HOME");
  });

  it("reports every missing or invalid key in one error", () => {
    const message = errorMessage({
      PORT: "not-a-port",
      LOG_LEVEL: "verbose",
      NODE_ENV: "staging",
    });

    expect(message.split("\n")[0]).toBe("Invalid config:");
    expect(message).toMatch(/^- PORT: /m);
    expect(message).toMatch(/^- DATABASE_URL: /m);
    expect(message).toMatch(/^- LOG_LEVEL: /m);
    expect(message).toMatch(/^- NODE_ENV: /m);
    expect(message).toMatch(/^- AUTH_ISSUER: /m);
    expect(message).toMatch(/^- AUTH_AUDIENCE: /m);
    expect(message).toMatch(/^- AUTH_JWKS_URL: /m);
    expect(message).toMatch(/^- BASE_URL: /m);
    expect(message).toMatch(/^- BETTER_AUTH_SECRET: /m);
    expect(message).toMatch(/^- GOOGLE_CLIENT_ID: /m);
    expect(message).toMatch(/^- GOOGLE_CLIENT_SECRET: /m);
    expect(message).toMatch(/^- COOKIE_DOMAIN: /m);
  });

  it("rejects a DATABASE_URL that is not a URL", () => {
    expect(errorMessage({ ...requiredEnv, DATABASE_URL: "not a url" })).toMatch(
      /^- DATABASE_URL: /m,
    );
  });

  it.each(["AUTH_ISSUER", "AUTH_JWKS_URL", "BASE_URL"])(
    "rejects an %s that is not a URL",
    (key) => {
      expect(errorMessage({ ...requiredEnv, [key]: "not a url" })).toMatch(
        new RegExp(`^- ${key}: `, "m"),
      );
    },
  );

  it("rejects an empty AUTH_AUDIENCE", () => {
    expect(errorMessage({ ...requiredEnv, AUTH_AUDIENCE: "" })).toMatch(
      /^- AUTH_AUDIENCE: /m,
    );
  });

  it("rejects a BETTER_AUTH_SECRET shorter than 32 characters", () => {
    expect(
      errorMessage({ ...requiredEnv, BETTER_AUTH_SECRET: "too-short" }),
    ).toMatch(/^- BETTER_AUTH_SECRET: /m);
  });

  it("rejects a LOG_LEVEL that pino does not know", () => {
    const message = errorMessage({
      ...requiredEnv,
      LOG_LEVEL: "verbose",
    });

    expect(message).toMatch(/^- LOG_LEVEL: .*"info"/m);
    expect(message.split("\n")).toHaveLength(2);
  });

  it("keeps the zod error as the cause", () => {
    expect(thrown({}).cause).toBeInstanceOf(ZodError);
  });
});
