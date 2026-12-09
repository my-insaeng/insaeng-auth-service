import type pg from "pg";
import type { z } from "zod";

export interface DbSource {
  query<Row>(
    text: string,
    values: readonly unknown[],
    rowSchema: z.ZodType<Row>,
  ): Promise<Row[]>;
  ping(): Promise<boolean>;
}

export interface PostgresDbSourceOptions {
  pool: pg.Pool;
}

export class PostgresDbSource implements DbSource {
  static readonly poolTimeouts = {
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
  };

  private readonly pool: pg.Pool;

  constructor({ pool }: PostgresDbSourceOptions) {
    this.pool = pool;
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
}
