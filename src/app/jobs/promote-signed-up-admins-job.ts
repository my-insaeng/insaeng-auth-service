import type { Logger } from "pino";
import type { PromoteSignedUpAdminsUseCase } from "../../domain/users/use-cases/promote-signed-up-admins-use-case.js";

export interface RunningJob {
  stop: () => Promise<void>;
}

export interface PromoteSignedUpAdminsJob {
  start(): RunningJob;
}

export interface StreamPromoteSignedUpAdminsJobOptions {
  adminEmails: readonly string[];
  logger: Logger;
}

export class StreamPromoteSignedUpAdminsJob implements PromoteSignedUpAdminsJob {
  constructor(
    private readonly promoteSignedUpAdmins: PromoteSignedUpAdminsUseCase,
    private readonly options: StreamPromoteSignedUpAdminsJobOptions,
  ) {}

  start(): RunningJob {
    const controller = new AbortController();
    const running = this.run(controller.signal);
    return {
      stop: () => {
        controller.abort();
        return running;
      },
    };
  }

  private async run(signal: AbortSignal): Promise<void> {
    const { adminEmails, logger } = this.options;
    for (;;) {
      try {
        for await (const email of this.promoteSignedUpAdmins.execute({
          adminEmails,
          signal,
        })) {
          logger.info({ email }, "promoted signed-up admin");
        }
        return;
      } catch (error) {
        if (signal.aborted) {
          return;
        }
        logger.error({ err: error }, "promoting signed-up admins failed");
      }
    }
  }
}
