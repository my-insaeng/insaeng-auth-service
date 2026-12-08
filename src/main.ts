import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import pino from "pino";
import type { Logger } from "pino";
import { EnvAppConfig } from "./app/app-config.js";
import type { AppConfig } from "./app/app-config.js";
import { NodeHttpRunner } from "./app/http/http-runner.js";
import type { RunningJob } from "./app/jobs/promote-signed-up-admins-job.js";
import { NodePgMigrationSource } from "./data/sources/db/migration-source.js";
import { createDependencies } from "./dependencies.js";

const migrationsDir = fileURLToPath(new URL("../migrations", import.meta.url));

export interface Service {
  port: number;
  stop: () => Promise<void>;
}

export async function main(
  env: NodeJS.ProcessEnv = process.env,
): Promise<Service> {
  const config: AppConfig = new EnvAppConfig(env);
  const {
    logger,
    app,
    bootstrapAdmins,
    promoteSignedUpAdminsJob,
    registrySyncJob,
    close,
  } = createDependencies(config);
  let promotingSignedUpAdmins: RunningJob | undefined;
  let syncingRegistry: RunningJob | undefined;

  try {
    await new NodePgMigrationSource({
      databaseUrl: config.databaseUrl,
      dir: migrationsDir,
      logger,
    }).run();
    const { promoted } = await bootstrapAdmins.execute({
      emails: config.bootstrapAdminEmails,
    });
    logger.info({ promoted }, "promoted bootstrap admins");
    promotingSignedUpAdmins = promoteSignedUpAdminsJob.start();
    syncingRegistry = registrySyncJob.start();
    const server = await new NodeHttpRunner(app, config.port).start();
    logger.info({ port: server.port }, "listening");

    return {
      port: server.port,
      stop: async () => {
        await server.stop();
        await promotingSignedUpAdmins?.stop();
        await syncingRegistry?.stop();
        await close();
        logger.info("stopped");
      },
    };
  } catch (error) {
    await promotingSignedUpAdmins?.stop();
    await syncingRegistry?.stop();
    await close();
    throw error;
  }
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) {
    return false;
  }
  return import.meta.url === pathToFileURL(realpathSync(entry)).href;
}

function stopOnSignals(service: Service, logger: Logger): void {
  const shutdown = (signal: NodeJS.Signals) => {
    logger.info({ signal }, "shutting down");
    service.stop().then(
      () => process.exit(0),
      (error: unknown) => {
        logger.fatal({ err: error }, "shutdown failed");
        process.exit(1);
      },
    );
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

if (isEntryPoint()) {
  const processLogger = pino();
  main().then(
    (service) => {
      stopOnSignals(service, processLogger);
    },
    (error: unknown) => {
      processLogger.fatal({ err: error }, "startup failed");
      process.exit(1);
    },
  );
}
