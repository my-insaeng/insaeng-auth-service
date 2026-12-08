import { Writable } from "node:stream";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IntervalRegistrySyncJob } from "../../../src/app/jobs/registry-sync-job.js";
import type { RunRegistrySyncUseCase } from "../../../src/domain/registry/use-cases/run-registry-sync-use-case.js";

interface LogLine {
  msg: string;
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

class StubRunRegistrySync implements RunRegistrySyncUseCase {
  runs = 0;
  private readonly pending: (() => void)[] = [];

  constructor(private readonly outcomes: ("hang" | Error)[] = []) {}

  execute(): Promise<void> {
    this.runs += 1;
    const outcome = this.outcomes.shift();
    if (outcome instanceof Error) {
      return Promise.reject(outcome);
    }
    if (outcome === "hang") {
      return new Promise((resolve) => this.pending.push(resolve));
    }
    return Promise.resolve();
  }

  finishHangingRuns(): void {
    for (const resolve of this.pending.splice(0)) {
      resolve();
    }
  }
}

function startJob(runRegistrySync: StubRunRegistrySync, intervalSeconds = 30) {
  const { logger, lines } = testLogger();
  const running = new IntervalRegistrySyncJob(runRegistrySync, {
    intervalSeconds,
    logger,
  }).start();
  return { running, lines };
}

describe("IntervalRegistrySyncJob", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("syncs on start and then every interval", async () => {
    const runRegistrySync = new StubRunRegistrySync();
    const { running } = startJob(runRegistrySync);

    expect(runRegistrySync.runs).toBe(1);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(runRegistrySync.runs).toBe(4);
    await running.stop();
  });

  it("skips ticks while a sync is still in progress", async () => {
    const runRegistrySync = new StubRunRegistrySync(["hang"]);
    const { running } = startJob(runRegistrySync);

    await vi.advanceTimersByTimeAsync(90_000);
    expect(runRegistrySync.runs).toBe(1);

    runRegistrySync.finishHangingRuns();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runRegistrySync.runs).toBe(2);
    await running.stop();
  });

  it("logs a failed sync and keeps syncing", async () => {
    const runRegistrySync = new StubRunRegistrySync([
      new Error("cluster unreachable"),
    ]);
    const { running, lines } = startJob(runRegistrySync);

    await vi.advanceTimersByTimeAsync(30_000);

    expect(runRegistrySync.runs).toBe(2);
    expect(lines.map((line) => [line.msg, line.err?.message])).toEqual([
      ["registry sync failed", "cluster unreachable"],
    ]);
    await running.stop();
  });

  it("waits for the sync in progress on stop and syncs no more", async () => {
    const runRegistrySync = new StubRunRegistrySync(["hang"]);
    const { running } = startJob(runRegistrySync);
    let stopped = false;

    const stopping = running.stop().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);

    runRegistrySync.finishHangingRuns();
    await stopping;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runRegistrySync.runs).toBe(1);
  });

  it("never syncs when the interval is zero", async () => {
    const runRegistrySync = new StubRunRegistrySync();
    const { running, lines } = startJob(runRegistrySync, 0);

    await vi.advanceTimersByTimeAsync(60_000);
    await running.stop();

    expect(runRegistrySync.runs).toBe(0);
    expect(lines.map((line) => line.msg)).toEqual([
      "registry sync is turned off",
    ]);
  });
});
