import { fileURLToPath } from "node:url";
import { createAuthData, createAuthDomain } from "@insaeng/auth";
import { Unauthenticated } from "@insaeng/auth/domain";
import { createLocalJWKSet, decodeJwt, decodeProtectedHeader } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BetterAuthTokenMinterRepo } from "../../../src/data/tokens/token-minter-repo.js";
import type { AccessTokenClaims } from "../../../src/domain/tokens/token-entity.js";
import {
  flowBaseUrl,
  migratedBetterAuth,
} from "../../support/better-auth-flow.js";

const { http, keys: keysSource, signer } = await migratedBetterAuth();
const repo = new BetterAuthTokenMinterRepo(signer);

const authzDir = fileURLToPath(new URL("../../../authz", import.meta.url));
const notesAudience = "https://notes.apps.example.test";
const gateLifetimeSeconds = 5 * 60;

const aliceClaims: AccessTokenClaims = {
  sub: "alice",
  aud: notesAudience,
  roles: ["viewer", "editor"],
  email: "alice@example.test",
  name: "Alice",
};

async function verifyAtNotes(token: string) {
  const { verifyAccessToken } = createAuthDomain(
    createAuthData({
      keys: createLocalJWKSet(await keysSource.getJwks()),
      issuer: flowBaseUrl,
      audience: notesAudience,
      authzDir,
    }),
  );
  return verifyAccessToken.execute(token);
}

function postOverHttp(body: unknown): Promise<Response> {
  return http.handler(
    new Request(`${flowBaseUrl}/api/auth/insaeng/sign-access-token`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: flowBaseUrl },
      body: JSON.stringify(body),
    }),
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("BetterAuthTokenMinterRepo", () => {
  it("mints an at+jwt signed with better-auth's EdDSA key", async () => {
    const token = await repo.mint({
      claims: aliceClaims,
      lifetimeSeconds: gateLifetimeSeconds,
    });

    const header = decodeProtectedHeader(token);
    const { keys } = await keysSource.getJwks();
    expect(header).toMatchObject({ typ: "at+jwt", alg: "EdDSA" });
    expect(keys.map((key) => key.kid)).toContain(header.kid);
  });

  it("issues the claims with the base URL as issuer, the lifetime and a token ID", async () => {
    const token = await repo.mint({
      claims: aliceClaims,
      lifetimeSeconds: gateLifetimeSeconds,
    });

    const payload = decodeJwt(token);
    expect(payload).toMatchObject({ ...aliceClaims, iss: flowBaseUrl });
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(gateLifetimeSeconds);
    expect(payload.jti).toEqual(expect.any(String));
  });

  it("verifies with @insaeng/auth as a user principal with the given roles", async () => {
    const token = await repo.mint({
      claims: aliceClaims,
      lifetimeSeconds: gateLifetimeSeconds,
    });

    await expect(verifyAtNotes(token)).resolves.toEqual({
      kind: "user",
      id: "alice",
      roles: ["viewer", "editor"],
      email: "alice@example.test",
      name: "Alice",
    });
  });

  it("mints a token that @insaeng/auth rejects once its lifetime has passed", async () => {
    const token = await repo.mint({ claims: aliceClaims, lifetimeSeconds: 60 });

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000);

    await expect(verifyAtNotes(token)).rejects.toBeInstanceOf(Unauthenticated);
  });

  it("refuses a lifetime that is not positive", async () => {
    await expect(
      repo.mint({ claims: aliceClaims, lifetimeSeconds: 0 }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("does not serve the signer over HTTP", async () => {
    const response = await postOverHttp({
      claims: aliceClaims,
      lifetimeSeconds: gateLifetimeSeconds,
    });

    expect(response.status).toBe(404);
  });
});
