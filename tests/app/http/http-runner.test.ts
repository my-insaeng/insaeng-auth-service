import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { NodeHttpRunner } from "../../../src/app/http/http-runner.js";
import { HealthRoute } from "../../../src/app/http/health/health-route.js";
import { HonoHttpServer } from "../../../src/app/http/http-server.js";
import { SessionAuthenticationMiddleware } from "../../../src/app/http/session-authentication-middleware.js";

function buildApp() {
  return new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new SessionAuthenticationMiddleware(
      {
        execute: () => Promise.resolve({ caller: undefined, setCookies: [] }),
      },
      "__Secure-better-auth.session_token",
    ),
    publicRoutes: [new HealthRoute(() => true)],
  }).app;
}

describe("NodeHttpRunner", () => {
  it("listens on an ephemeral port and stops cleanly", async () => {
    const app = buildApp();
    const server = await new NodeHttpRunner(app, 0).start();
    expect(server.port).toBeGreaterThan(0);

    const response = await fetch(
      `http://127.0.0.1:${String(server.port)}/healthz`,
    );
    expect(response.status).toBe(200);

    await server.stop();
    await expect(
      fetch(`http://127.0.0.1:${String(server.port)}/healthz`),
    ).rejects.toThrow();
  });

  it("rejects when the port is taken", async () => {
    const app = buildApp();
    const first = await new NodeHttpRunner(app, 0).start();
    await expect(new NodeHttpRunner(app, first.port).start()).rejects.toThrow(
      /EADDRINUSE/,
    );
    await first.stop();
  });
});
