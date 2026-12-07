import { serve as listen } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";

export type FetchApp = Pick<Parameters<typeof listen>[0], "fetch">;

export interface RunningServer {
  port: number;
  stop: () => Promise<void>;
}

function close(server: ServerType): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

export interface HttpRunner {
  start(): Promise<RunningServer>;
}

export class NodeHttpRunner implements HttpRunner {
  constructor(
    private readonly app: FetchApp,
    private readonly port: number,
  ) {}

  start(): Promise<RunningServer> {
    return new Promise((resolve, reject) => {
      const server = listen(
        { fetch: this.app.fetch, port: this.port },
        (info) => {
          server.off("error", reject);
          resolve({ port: info.port, stop: () => close(server) });
        },
      );
      server.once("error", reject);
    });
  }
}
