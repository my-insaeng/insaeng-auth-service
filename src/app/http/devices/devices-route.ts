import { OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { AuthEnv } from "@insaeng/auth/hono";
import {
  type Device,
  NotFound,
} from "../../../domain/devices/device-entity.js";
import type { ListDevicesUseCase } from "../../../domain/devices/use-cases/list-devices-use-case.js";
import type { RevokeDeviceUseCase } from "../../../domain/devices/use-cases/revoke-device-use-case.js";
import {
  permissionSecuritySchema,
  unauthenticatedResponseSchema,
} from "../auth-schema.js";
import type { HttpRoute } from "../http-server.js";
import {
  createProblemErrorHandler,
  validationErrorHandler,
} from "../problem-error-handler.js";
import { problemResponseSchema } from "../problem-schema.js";
import {
  type DeviceResponse,
  DeviceListSchema,
  DeviceParamsSchema,
} from "./devices-schema.js";

const listDevicesOperation = createRoute({
  method: "get",
  path: "/api/devices",
  tags: ["devices"],
  summary: "List the caller's signed-in devices",
  security: permissionSecuritySchema("devices:read"),
  responses: {
    200: {
      description: "The devices signed in to the caller's account",
      content: { "application/json": { schema: DeviceListSchema } },
    },
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not list devices"),
    500: problemResponseSchema("Unexpected error"),
  },
});

const revokeDeviceOperation = createRoute({
  method: "delete",
  path: "/api/devices/{id}",
  tags: ["devices"],
  summary: "Sign out one of the caller's devices",
  security: permissionSecuritySchema("devices:revoke"),
  request: { params: DeviceParamsSchema },
  responses: {
    204: { description: "The device is signed out" },
    401: unauthenticatedResponseSchema,
    403: problemResponseSchema("The caller may not revoke this device"),
    404: problemResponseSchema("No such device"),
    500: problemResponseSchema("Unexpected error"),
  },
});

const devicesErrorHandler = createProblemErrorHandler((error) =>
  error instanceof NotFound
    ? { status: 404, detail: error.message }
    : undefined,
);

function toDeviceResponse(device: Device): DeviceResponse {
  return {
    id: device.id,
    clientId: device.clientId,
    clientName: device.clientName,
    createdAt: device.createdAt.toISOString(),
    expiresAt: device.expiresAt.toISOString(),
  };
}

export class DevicesRoute implements HttpRoute {
  constructor(
    private readonly listDevices: ListDevicesUseCase,
    private readonly revokeDevice: RevokeDeviceUseCase,
  ) {}

  register(app: OpenAPIHono): void {
    const devices = new OpenAPIHono<AuthEnv>({
      defaultHook: validationErrorHandler,
    });
    devices.onError(devicesErrorHandler);

    devices.openapi(listDevicesOperation, async (c) => {
      const owned = await this.listDevices.execute({
        caller: c.var.principal,
      });
      return c.json({ devices: owned.map(toDeviceResponse) }, 200);
    });

    devices.openapi(revokeDeviceOperation, async (c) => {
      const { id } = c.req.valid("param");
      await this.revokeDevice.execute({ id, caller: c.var.principal });
      return c.body(null, 204);
    });

    app.route("/", devices);
  }
}
