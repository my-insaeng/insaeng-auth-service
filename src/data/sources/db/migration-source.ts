import { runner } from "node-pg-migrate";

interface LogMethod {
  (obj: object, msg?: string): void;
  (msg: string): void;
}

export interface MigrationLogger {
  info: LogMethod;
  warn: LogMethod;
  error: LogMethod;
}

export interface MigrationSourceOptions {
  databaseUrl: string;
  dir: string;
  logger: MigrationLogger;
}

export interface MigrationSource {
  run(): Promise<void>;
}

export class NodePgMigrationSource implements MigrationSource {
  constructor(private readonly options: MigrationSourceOptions) {}

  async run(): Promise<void> {
    const { databaseUrl, dir, logger } = this.options;
    const applied = await runner({
      databaseUrl,
      dir,
      logger,
      migrationsTable: "pgmigrations",
      direction: "up",
      advisoryLockMode: "wait",
      checkOrder: true,
    });
    logger.info(
      { migrations: applied.map(({ name }) => name) },
      "migrations applied",
    );
  }
}
