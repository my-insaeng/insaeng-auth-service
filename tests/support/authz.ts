import { fileURLToPath } from "node:url";
import { createAuth } from "@insaeng/auth";
import { TestIssuerSource } from "@insaeng/auth/testing";

export type TestAssertCan = ReturnType<typeof createAuth>["assertCan"];

const authzDir = fileURLToPath(new URL("../../authz", import.meta.url));

export async function createTestAssertCan(): Promise<TestAssertCan> {
  const issuer = await TestIssuerSource.create();
  return createAuth({
    keys: issuer.keys,
    issuer: issuer.issuer,
    audience: issuer.audience,
    authzDir,
  }).assertCan;
}
