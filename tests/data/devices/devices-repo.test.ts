import { beforeAll, describe, expect, it } from "vitest";
import { BetterAuthDevicesRepo } from "../../../src/data/devices/devices-repo.js";
import {
  BetterAuthFlow,
  migratedBetterAuth,
} from "../../support/better-auth-flow.js";

const { instance, devices, registry } = await migratedBetterAuth();
const repo = new BetterAuthDevicesRepo(devices, registry);
const flow = new BetterAuthFlow(instance);

const clientName = "insaeng CLI";
const client = {
  clientId: "insaeng-cli",
  redirectUri: "http://127.0.0.1:8765/callback",
  resource: "https://notes.apps.example.test",
};

beforeAll(() => flow.registerPublicClient(client, clientName));

async function signInDevice(userId: string): Promise<string> {
  const { body } = await flow.signInWithPkce(userId, client);
  return body.refresh_token ?? "";
}

describe("BetterAuthDevicesRepo", () => {
  it("lists one device per signed-in refresh token of the user, with the client's name", async () => {
    const userId = await flow.createUser();
    await signInDevice(userId);
    await signInDevice(userId);
    await signInDevice(await flow.createUser());

    const devices = await repo.listByUser(userId);

    expect(devices).toEqual([
      expect.objectContaining({
        userId,
        clientId: client.clientId,
        clientName,
      }),
      expect.objectContaining({
        userId,
        clientId: client.clientId,
        clientName,
      }),
    ]);
    expect(devices[0]?.id).not.toBe(devices[1]?.id);
    expect(devices[0]?.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("counts only the newest token of a rotated chain", async () => {
    const userId = await flow.createUser();
    const refreshToken = await signInDevice(userId);
    const [original] = await repo.listByUser(userId);

    const refreshed = await flow.refresh(refreshToken, client);
    const devices = await repo.listByUser(userId);

    expect(refreshed.status).toBe(200);
    expect(devices).toHaveLength(1);
    expect(devices[0]?.id).not.toBe(original?.id);
    await expect(repo.findById(original?.id ?? "")).resolves.toBeUndefined();
    await expect(repo.findById(devices[0]?.id ?? "")).resolves.toEqual(
      devices[0],
    );
  });

  it("finds a device by id and stops finding it once revoked", async () => {
    const userId = await flow.createUser();
    const refreshToken = await signInDevice(userId);
    const [device] = await repo.listByUser(userId);

    await expect(repo.findById(device?.id ?? "")).resolves.toEqual(device);

    await repo.revoke(device?.id ?? "");

    await expect(repo.findById(device?.id ?? "")).resolves.toBeUndefined();
    await expect(repo.listByUser(userId)).resolves.toEqual([]);
    await expect(flow.refresh(refreshToken, client)).resolves.toMatchObject({
      status: 400,
      body: { error: "invalid_grant" },
    });
  });

  it("signs out only the revoked device, leaving the user's other devices on the client", async () => {
    const userId = await flow.createUser();
    const laptopToken = await signInDevice(userId);
    const [laptop] = await repo.listByUser(userId);
    const phoneToken = await signInDevice(userId);
    const phone = (await repo.listByUser(userId)).find(
      (device) => device.id !== laptop?.id,
    );

    await repo.revoke(phone?.id ?? "");
    const phoneRefresh = await flow.refresh(phoneToken, client);
    const laptopRefresh = await flow.refresh(laptopToken, client);

    expect(phoneRefresh).toMatchObject({
      status: 400,
      body: { error: "invalid_grant" },
    });
    expect(laptopRefresh.status).toBe(200);
    await expect(repo.listByUser(userId)).resolves.toHaveLength(1);
  });

  it("leaves out expired tokens", async () => {
    const userId = await flow.createUser();
    await signInDevice(userId);
    const [device] = await repo.listByUser(userId);
    const later = new BetterAuthDevicesRepo(
      devices,
      registry,
      () => new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    );

    await expect(later.listByUser(userId)).resolves.toEqual([]);
    await expect(later.findById(device?.id ?? "")).resolves.toBeUndefined();
  });
});
