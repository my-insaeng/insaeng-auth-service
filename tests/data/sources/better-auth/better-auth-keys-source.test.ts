import { errors, generateKeyPair, jwtVerify, SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";
import {
  migratedBetterAuth,
  migratedPool,
} from "../../../support/better-auth-flow.js";

const { keys, signer } = await migratedBetterAuth();
const rotatingPool = await migratedPool();
const rotating = await migratedBetterAuth(rotatingPool);
const notesResource = "https://notes.apps.example.test";

describe("PostgresBetterAuthKeysSource", () => {
  it("serves a JWKS from the migrated jwks table", async () => {
    const jwks = await keys.getJwks();

    expect(jwks.keys).toEqual([
      expect.objectContaining({ kty: "OKP", crv: "Ed25519" }),
    ]);
  });

  it("verifies a token it signed with the key from its JWKS", async () => {
    const token = await signer.signAccessToken(
      { sub: "alice", aud: notesResource, roles: [] },
      300,
    );

    const { payload } = await jwtVerify(token, (header, flattened) =>
      keys.getVerificationKey(header, flattened),
    );

    expect(payload).toMatchObject({ sub: "alice", aud: notesResource });
  });

  it("finds no verification key for an unknown kid", async () => {
    const { privateKey } = await generateKeyPair("EdDSA");
    const token = await new SignJWT({ sub: "mallory" })
      .setProtectedHeader({ alg: "EdDSA", kid: "unknown-kid" })
      .sign(privateKey);

    await expect(
      jwtVerify(token, (header, flattened) =>
        keys.getVerificationKey(header, flattened),
      ),
    ).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
  });

  it("stops verifying a token a few minutes after its key leaves the JWKS", async () => {
    const token = await rotating.signer.signAccessToken(
      { sub: "alice", aud: notesResource, roles: [] },
      60 * 60,
    );
    const verify = () =>
      jwtVerify(token, (header, flattened) =>
        rotating.keys.getVerificationKey(header, flattened),
      );
    await verify();

    await rotatingPool.query("DELETE FROM jwks");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 10 * 60 * 1000);

      await expect(verify()).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
    } finally {
      vi.useRealTimers();
    }
  });
});
