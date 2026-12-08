import type { Logger } from "pino";
import type { RunRegistrySyncUseCase } from "../../domain/registry/use-cases/run-registry-sync-use-case.js";
import type { RunningJob } from "./promote-signed-up-admins-job.js";

export interface RegistrySyncJob {
  start(): RunningJob;
}

export interface IntervalRegistrySyncJobOptions {
  intervalSeconds: number;
  logger: Logger;
}

export class IntervalRegistrySyncJob implements RegistrySyncJob {
  constructor(
    private readonly runRegistrySync: RunRegistrySyncUseCase,
    private readonly options: IntervalRegistrySyncJobOptions,
  ) {}

  start(): RunningJob {
    const { intervalSeconds, logger } = this.options;
    if (intervalSeconds === 0) {
      logger.info("registry sync is turned off");
      return { stop: () => Promise.resolve() };
    }
    let inProgress: Promise<void> | undefined;
    const tick = () => {
      inProgress ??= this.runOnce().finally(() => {
        inProgress = undefined;
      });
    };
    tick();
    const timer = setInterval(tick, intervalSeconds * 1000);
    return {
      stop: async () => {
        clearInterval(timer);
        await inProgress;
      },
    };
  }

  private async runOnce(): Promise<void> {
    try {
      await this.runRegistrySync.execute();
    } catch (error) {
      this.options.logger.error({ err: error }, "registry sync failed");
    }
  }
}
