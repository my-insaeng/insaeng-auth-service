import { z } from "zod";
import type { DeclaredRegistryRepo } from "../../domain/registry/declared-registry-repo.js";
import {
  declaredRegistryProblems,
  InvalidDeclaredRegistry,
  type DeclaredApp,
  type DeclaredClient,
  type DeclaredRegistry,
} from "../../domain/registry/registry-entity.js";
import type { JsonFileSource } from "../sources/file/json-file-source.js";

const nameSchema = z.string().min(1).max(253);

const roleNameSchema = z
  .string()
  .max(63)
  .regex(/^[a-z][a-z0-9-]*$/);

const appSchema = z.strictObject({
  name: nameSchema,
  host: z.string().min(1).max(253),
  displayName: z.string().min(1).max(128),
  roles: z
    .array(
      z.strictObject({
        name: roleNameSchema,
        description: z.string().max(512).default(""),
      }),
    )
    .min(1)
    .max(64),
});

const redirectUrisSchema = z.array(z.string().min(1).max(2048)).max(32);
const grantTypesSchema = z
  .array(z.enum(["authorization_code", "refresh_token"]))
  .max(2);
const appsSchema = z.array(nameSchema).max(64);
const jwksSchema = z
  .array(z.looseObject({ kty: z.string(), kid: z.string().exactOptional() }))
  .max(16);
const grantsSchema = z
  .array(
    z.strictObject({
      app: nameSchema,
      roles: z.array(roleNameSchema).min(1).max(64),
    }),
  )
  .max(64);

const clientSchema = z.discriminatedUnion("type", [
  z.strictObject({
    name: nameSchema,
    type: z.literal("public"),
    redirectUris: redirectUrisSchema.min(1),
    grantTypes: grantTypesSchema.min(1),
    apps: appsSchema.default([]),
    jwks: jwksSchema.default([]),
    grants: grantsSchema.default([]),
  }),
  z.strictObject({
    name: nameSchema,
    type: z.literal("service"),
    redirectUris: redirectUrisSchema.default([]),
    grantTypes: grantTypesSchema.default([]),
    apps: appsSchema.default([]),
    jwks: jwksSchema.min(1),
    grants: grantsSchema.default([]),
  }),
]);

const registrySchema: z.ZodType<DeclaredRegistry> = z.strictObject({
  apps: z.array(appSchema),
  clients: z.array(clientSchema),
});

export class FileDeclaredRegistryRepo implements DeclaredRegistryRepo {
  constructor(
    private readonly source: JsonFileSource,
    private readonly path: string,
  ) {}

  async listApps(): Promise<DeclaredApp[]> {
    return [...(await this.read()).apps];
  }

  async listClients(): Promise<DeclaredClient[]> {
    return [...(await this.read()).clients];
  }

  writeAppStatus(): Promise<void> {
    return Promise.resolve();
  }

  writeClientStatus(): Promise<void> {
    return Promise.resolve();
  }

  private async read(): Promise<DeclaredRegistry> {
    const registry = await this.source.read(this.path, registrySchema);
    const problems = declaredRegistryProblems(registry);
    if (problems.length > 0) {
      throw new InvalidDeclaredRegistry(problems);
    }
    return registry;
  }
}
