import { z } from "@hono/zod-openapi";

export const DeviceSchema = z
  .object({
    id: z.string(),
    clientId: z.string(),
    clientName: z.string(),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
  })
  .openapi("Device");

export type DeviceResponse = z.infer<typeof DeviceSchema>;

export const DeviceListSchema = z
  .object({ devices: z.array(DeviceSchema) })
  .openapi("DeviceList");

export const DeviceParamsSchema = z.object({
  id: z.string().openapi({
    param: { name: "id", in: "path" },
    description: "The device's id, as the device list gives it",
    example: "a1b2c3",
  }),
});
