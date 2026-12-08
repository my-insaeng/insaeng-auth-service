import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { StreamPromoteSignedUpAdminsJob } from "../../../src/app/jobs/promote-signed-up-admins-job.js";
import type {
  PromoteSignedUpAdminsInput,
  PromoteSignedUpAdminsUseCase,
} from "../../../src/domain/users/use-cases/promote-signed-up-admins-use-case.js";

interface LogLine {
  level: number;
  msg: string;
  email?: string;
  err?: { message: string };
}

function testLogger() {
  const lines: LogLine[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(JSON.parse(chunk.toString()) as LogLine);
      callback();
    },
  });
  return { logger: pino({ level: "info" }, stream), lines };
}

function aborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    signal.addEventListener("abort", () => {
      resolve();
    });
  });
}

class FakePromoteSignedUpAdmins implements PromoteSignedUpAdminsUseCase {
  readonly signals: AbortSignal[] = [];

  constructor(private readonly runs: (string[] | Error)[]) {}

  async *execute({
    adminEmails,
    signal,
  }: PromoteSignedUpAdminsInput): AsyncIterable<string> {
    expect(adminEmails).toEqual(["alice@example.com"]);
    this.signals.push(signal);
    const run = this.runs.shift() ?? [];
    if (run instanceof Error) {
      throw run;
    }
    yield* run;
    await aborted(signal);
  }
}

function startJob(runs: (string[] | Error)[]) {
  const { logger, lines } = testLogger();
  const promoteSignedUpAdmins = new FakePromoteSignedUpAdmins(runs);
  const running = new StreamPromoteSignedUpAdminsJob(promoteSignedUpAdmins, {
    adminEmails: ["alice@example.com"],
    logger,
  }).start();
  return { running, promoteSignedUpAdmins, lines };
}

describe("StreamPromoteSignedUpAdminsJob", () => {
  it("logs each admin it promotes until it is stopped", async () => {
    const { running, promoteSignedUpAdmins, lines } = startJob([
      ["alice@example.com"],
    ]);

    await vi.waitFor(() => {
      expect(lines).toEqual([
        expect.objectContaining({
          msg: "promoted signed-up admin",
          email: "alice@example.com",
        }),
      ]);
    });
    await running.stop();

    expect(
      promoteSignedUpAdmins.signals.map((signal) => signal.aborted),
    ).toEqual([true]);
  });

  it("logs a failure and keeps promoting", async () => {
    const { running, lines } = startJob([
      new Error("database down"),
      ["alice@example.com"],
    ]);

    await vi.waitFor(() => {
      expect(lines.map((line) => line.msg)).toEqual([
        "promoting signed-up admins failed",
        "promoted signed-up admin",
      ]);
    });
    await running.stop();

    expect(lines[0]?.err?.message).toBe("database down");
  });
});
