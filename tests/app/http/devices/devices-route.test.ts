import { Forbidden, type Principal } from "@insaeng/auth/domain";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { DevicesRoute } from "../../../../src/app/http/devices/devices-route.js";
import { HonoHttpServer } from "../../../../src/app/http/http-server.js";
import { SessionAuthenticationMiddleware } from "../../../../src/app/http/session-authentication-middleware.js";
import {
  type Device,
  NotFound,
} from "../../../../src/domain/devices/device-entity.js";
import type {
  ListDevicesInput,
  ListDevicesUseCase,
} from "../../../../src/domain/devices/use-cases/list-devices-use-case.js";
import type {
  RevokeDeviceInput,
  RevokeDeviceUseCase,
} from "../../../../src/domain/devices/use-cases/revoke-device-use-case.js";
import { ResolveSessionCallerUseCaseImpl } from "../../../../src/domain/sessions/use-cases/resolve-session-caller-use-case.js";
import { aDevice } from "../../../support/devices/fake-repo.js";
import {
  FakeSessionsRepo,
  aSession,
} from "../../../support/sessions/fake-repo.js";

const aliceCookie = "__Secure-better-auth.session_token=alice";
const problemContentType = "application/problem+json";

class StubListDevices implements ListDevicesUseCase {
  readonly callers: Principal[] = [];

  constructor(private readonly devices: Device[]) {}

  execute({ caller }: ListDevicesInput): Promise<Device[]> {
    this.callers.push(caller);
    return Promise.resolve(this.devices);
  }
}

class StubRevokeDevice implements RevokeDeviceUseCase {
  readonly inputs: RevokeDeviceInput[] = [];

  constructor(private readonly failure?: Error) {}

  execute(input: RevokeDeviceInput): Promise<void> {
    this.inputs.push(input);
    return this.failure === undefined
      ? Promise.resolve()
      : Promise.reject(this.failure);
  }
}

function buildApp({
  devices = [aDevice()],
  revokeFailure,
}: { devices?: Device[]; revokeFailure?: Error } = {}) {
  const listDevices = new StubListDevices(devices);
  const revokeDevice = new StubRevokeDevice(revokeFailure);
  const sessions = new FakeSessionsRepo({ [aliceCookie]: aSession() });
  const server = new HonoHttpServer({
    logger: pino({ level: "silent" }),
    authentication: new SessionAuthenticationMiddleware(
      new ResolveSessionCallerUseCaseImpl(
        sessions,
        () => new Date("2026-01-01T00:00:00.000Z"),
      ),
      "__Secure-better-auth.session_token",
    ),
    publicRoutes: [],
    routes: [new DevicesRoute(listDevices, revokeDevice)],
  });
  return { app: server.app, listDevices, revokeDevice };
}

function asAlice(init: RequestInit = {}): RequestInit {
  return { ...init, headers: { Cookie: aliceCookie } };
}

describe("DevicesRoute", () => {
  it("lists the caller's devices with ISO timestamps", async () => {
    const { app, listDevices } = buildApp();

    const response = await app.request("/api/devices", asAlice());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      devices: [
        {
          id: "device-1",
          clientId: "insaeng-cli",
          clientName: "insaeng CLI",
          createdAt: "2026-01-01T00:00:00.000Z",
          expiresAt: "2026-02-01T00:00:00.000Z",
        },
      ],
    });
    expect(listDevices.callers).toEqual([
      expect.objectContaining({ kind: "user", id: "alice" }),
    ]);
  });

  it("revokes a device for the caller", async () => {
    const { app, revokeDevice } = buildApp();

    const response = await app.request(
      "/api/devices/device-1",
      asAlice({ method: "DELETE" }),
    );

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(revokeDevice.inputs).toEqual([
      {
        id: "device-1",
        caller: expect.objectContaining({ id: "alice" }) as unknown,
      },
    ]);
  });

  it("answers an unknown device with a 404 problem", async () => {
    const { app } = buildApp({ revokeFailure: new NotFound("missing") });

    const response = await app.request(
      "/api/devices/missing",
      asAlice({ method: "DELETE" }),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe(problemContentType);
    expect(await response.json()).toMatchObject({
      status: 404,
      detail: "Device missing not found",
      instance: "/api/devices/missing",
    });
  });

  it("answers someone else's device with a 403 problem", async () => {
    const { app } = buildApp({
      revokeFailure: new Forbidden("devices:revoke"),
    });

    const response = await app.request(
      "/api/devices/device-2",
      asAlice({ method: "DELETE" }),
    );

    expect(response.status).toBe(403);
    expect(response.headers.get("content-type")).toBe(problemContentType);
  });

  it("answers without a session cookie with a 401 problem", async () => {
    const { app, listDevices, revokeDevice } = buildApp();

    const listed = await app.request("/api/devices");
    const revoked = await app.request("/api/devices/device-1", {
      method: "DELETE",
    });

    expect(listed.status).toBe(401);
    expect(revoked.status).toBe(401);
    expect(listDevices.callers).toEqual([]);
    expect(revokeDevice.inputs).toEqual([]);
  });

  it("documents both operations behind the session cookie", async () => {
    const response = await buildApp().app.request("/openapi.json");
    const document = (await response.json()) as {
      paths: Record<string, Record<string, { security: unknown }>>;
    };

    expect(document.paths["/api/devices"]?.get?.security).toEqual([
      { insaeng: ["devices:read"] },
    ]);
    expect(document.paths["/api/devices/{id}"]?.delete?.security).toEqual([
      { insaeng: ["devices:revoke"] },
    ]);
  });
});
