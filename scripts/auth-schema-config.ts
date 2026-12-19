import { env } from "node:process";
import pg from "pg";
import { PostgresBetterAuthInstanceSource } from "../src/data/sources/better-auth/better-auth-instance-source.js";
import { PostgresDbSource } from "../src/data/sources/db/db-source.js";
import { PostgresPrincipalRolesSource } from "../src/data/sources/db/principal-roles-source.js";

const databaseUrl = env.AUTH_SCHEMA_DATABASE_URL;
if (databaseUrl === undefined) {
  throw new Error("AUTH_SCHEMA_DATABASE_URL must name the throwaway database");
}

const pool = new pg.Pool({ connectionString: databaseUrl });

export const auth = new PostgresBetterAuthInstanceSource({
  pool,
  principalRoles: new PostgresPrincipalRolesSource(
    new PostgresDbSource({ pool }),
  ),
  baseUrl: "https://auth.schema.invalid",
  secret: "auth-schema-generation-secret-not-used-at-runtime",
  googleClientId: "auth-schema-google-client-id",
  googleClientSecret: "auth-schema-google-client-secret",
  cookieDomain: "schema.invalid",
}).auth;
