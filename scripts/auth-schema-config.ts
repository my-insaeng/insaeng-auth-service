import { env } from "node:process";
import pg from "pg";
import { PostgresBetterAuthSource } from "../src/data/sources/better-auth/better-auth-source.js";

const databaseUrl = env.AUTH_SCHEMA_DATABASE_URL;
if (databaseUrl === undefined) {
  throw new Error("AUTH_SCHEMA_DATABASE_URL must name the throwaway database");
}

export const auth = new PostgresBetterAuthSource({
  pool: new pg.Pool({ connectionString: databaseUrl }),
  baseUrl: "https://auth.schema.invalid",
  secret: "auth-schema-generation-secret-not-used-at-runtime",
  googleClientId: "auth-schema-google-client-id",
  googleClientSecret: "auth-schema-google-client-secret",
  cookieDomain: "schema.invalid",
}).auth;
