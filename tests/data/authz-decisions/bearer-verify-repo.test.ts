import { fileURLToPath } from "node:url";
import {
  decodeJwt,
  decodeProtectedHeader,
  generateKeyPair,
  SignJWT,
} from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalBearerVerifyRepo } from "../../../src/data/authz-decisions/bearer-verify-repo.js";
import { PostgresBetterAuthSource } from "../../../src/data/sources/better-auth/better-auth-source.js";
import { PostgresPrincipalRolesSource } from "../../../src/data/sources/db/principal-roles-source.js";
import { PostgresDbSource } from "../../../src/data/sources/db/db-source.js";
import { BetterAuthTokenMinterRepo } from "../../../src/data/tokens/token-minter-repo.js";
import type { AccessTokenClaims } from "../../../src/domain/tokens/token-entity.js";
import {
  flowBaseUrl,
  migratedBetterAuthSource,
} from "../../support/better-auth-flow.js";

const source = await migratedBetterAuthSource();
const minter = new BetterAuthTokenMinterRepo(source);
const authzDir = fileURLToPath(new URL("../../../authz", import.meta.url));
const repo = new LocalBearerVerifyRepo({
  source,
  issuer: flowBaseUrl,
  authzDir,
});

const notesAudience = "https://notes.apps.example.test";
const photosAudience = "https://photos.apps.example.test";
const lifetimeSeconds = 5 * 60;

const aliceClaims: AccessTokenClaims = {
  sub: "alice",
  aud: notesAudience,
  roles: ["viewer"],
  email: "alice@example.test",
  name: "Alice",
};

function mint(claims: AccessTokenClaims = aliceClaims): Promise<string> {
  return minter.mint({ claims, lifetimeSeconds });
}

function sourceWithIssuer(baseUrl: string): PostgresBetterAuthSource {
  const pool = source.auth.options.database;
  return new PostgresBetterAuthSource({
    pool,
    principalRoles: new PostgresPrincipalRolesSource(
      new PostgresDbSource({ pool }),
    ),
    baseUrl,
    secret: "test-secret-that-is-at-least-32-characters-long",
    googleClientId: "google-client-id",
    googleClientSecret: "google-client-secret",
    cookieDomain: "apps.example.test",
  });
}

async function forgedToken(kid: string): Promise<string> {
  const { privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  return new SignJWT({ roles: ["viewer"] })
    .setProtectedHeader({ alg: "EdDSA", typ: "at+jwt", kid })
    .setSubject("alice")
    .setIssuer(flowBaseUrl)
    .setAudience(notesAudience)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("LocalBearerVerifyRepo", () => {
  it("verifies a minted token for its app as a user principal", async () => {
    const token = await mint();

    await expect(
      repo.verify({ token, audience: notesAudience }),
    ).resolves.toEqual({
      kind: "user",
      id: "alice",
      roles: ["viewer"],
      email: "alice@example.test",
      name: "Alice",
    });
  });

  it("verifies a token whose client_id is its subject as a client principal", async () => {
    const token = await mint({
      sub: "notes-worker",
      aud: notesAudience,
      client_id: "notes-worker",
      roles: ["writer"],
    });

    await expect(
      repo.verify({ token, audience: notesAudience }),
    ).resolves.toEqual({
      kind: "client",
      id: "notes-worker",
      roles: ["writer"],
    });
  });

  it("verifies each app's tokens against that app only", async () => {
    const notesToken = await mint();
    const photosToken = await mint({ ...aliceClaims, aud: photosAudience });

    await expect(
      repo.verify({ token: photosToken, audience: photosAudience }),
    ).resolves.toMatchObject({ id: "alice" });
    await expect(
      repo.verify({ token: notesToken, audience: photosAudience }),
    ).resolves.toBeUndefined();
  });

  it("rejects an expired token", async () => {
    const token = await mint();

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + (lifetimeSeconds + 1) * 1000);

    await expect(
      repo.verify({ token, audience: notesAudience }),
    ).resolves.toBeUndefined();
  });

  it("rejects a token from another issuer signed with the same keys", async () => {
    const token = await new BetterAuthTokenMinterRepo(
      sourceWithIssuer("https://other.apps.example.test"),
    ).mint({ claims: aliceClaims, lifetimeSeconds });

    expect(decodeJwt(token).iss).toBe("https://other.apps.example.test");
    await expect(
      repo.verify({ token, audience: notesAudience }),
    ).resolves.toBeUndefined();
  });

  it("rejects a token signed with auth's keys that is not an at+jwt", async () => {
    const { token } = await source.auth.api.signJWT({
      body: { payload: { ...aliceClaims, iss: flowBaseUrl } },
    });

    expect(decodeProtectedHeader(token).typ).not.toBe("at+jwt");
    expect(decodeJwt(token)).toMatchObject({
      aud: notesAudience,
      sub: "alice",
    });
    await expect(
      repo.verify({ token, audience: notesAudience }),
    ).resolves.toBeUndefined();
  });

  it("rejects a token forged with another key under auth's key ID", async () => {
    const kid = decodeProtectedHeader(await mint()).kid ?? "";
    expect(kid).not.toBe("");

    await expect(
      repo.verify({ token: await forgedToken(kid), audience: notesAudience }),
    ).resolves.toBeUndefined();
  });

  it("rejects a token forged with an unknown key ID", async () => {
    await expect(
      repo.verify({
        token: await forgedToken("unknown-kid"),
        audience: notesAudience,
      }),
    ).resolves.toBeUndefined();
  });

  it("rejects a token that is not a JWT", async () => {
    await expect(
      repo.verify({ token: "not-a-jwt", audience: notesAudience }),
    ).resolves.toBeUndefined();
  });

  it("throws when the keys cannot be loaded", async () => {
    const token = await mint();
    const failing = new LocalBearerVerifyRepo({
      source: {
        getVerificationKey: () => Promise.reject(new Error("database down")),
      },
      issuer: flowBaseUrl,
      authzDir,
    });

    await expect(
      failing.verify({ token, audience: notesAudience }),
    ).rejects.toThrow("database down");
  });
});
