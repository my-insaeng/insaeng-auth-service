import pg from "pg";
import type { z } from "zod";

export interface DbSource {
  query<Row>(
    text: string,
    values: readonly unknown[],
    rowSchema: z.ZodType<Row>,
  ): Promise<Row[]>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export interface DbSourceLogger {
  warn(obj: object, msg: string): void;
}

export interface PostgresDbSourceOptions {
  databaseUrl: string;
  logger: DbSourceLogger;
}

export class PostgresDbSource implements DbSource {
  private readonly pool: pg.Pool;

  constructor({ databaseUrl, logger }: PostgresDbSourceOptions) {
    this.pool = new pg.Pool({ connectionString: databaseUrl });
    this.pool.on("error", (err) => {
      logger.warn({ err }, "idle database client failed");
    });
  }

  async query<Row>(
    text: string,
    values: readonly unknown[],
    rowSchema: z.ZodType<Row>,
  ): Promise<Row[]> {
    const result = await this.pool.query(text, [...values]);
    return result.rows.map((row) => rowSchema.parse(row));
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
