import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, inject } from "vitest";

async function withAdmin(
  adminUrl: string,
  run: (client: pg.Client) => Promise<unknown>,
) {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

export async function freshDatabase(): Promise<string> {
  const adminUrl = inject("postgresAdminUrl");
  const name = `test_${randomUUID().replaceAll("-", "")}`;

  await withAdmin(adminUrl, (client) =>
    client.query(`CREATE DATABASE "${name}"`),
  );
  afterAll(() =>
    withAdmin(adminUrl, (client) =>
      client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
    ),
  );

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.toString();
}
