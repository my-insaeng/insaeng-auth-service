import { z } from "zod";
import type { DeclaredRegistryRepo } from "../../domain/registry/declared-registry-repo.js";
import type {
  DeclaredApp,
  DeclaredClient,
  SyncStatus,
} from "../../domain/registry/registry-entity.js";
import type {
  KubernetesResource,
  KubernetesResourceRef,
  KubernetesSource,
  KubernetesStatus,
} from "../sources/kubernetes/kubernetes-source.js";

const roleNameSchema = z
  .string()
  .max(63)
  .regex(/^[a-z][a-z0-9-]*$/);

const appResourceSchema = z
  .object({
    metadata: z.object({ name: z.string() }),
    spec: z.object({
      host: z.string().min(1).max(253),
      displayName: z.string().max(128).optional(),
      roles: z
        .array(
          z.object({
            name: roleNameSchema,
            description: z.string().max(512).default(""),
          }),
        )
        .min(1)
        .max(64),
    }),
  })
  .transform(({ metadata, spec }): DeclaredApp => ({
    name: metadata.name,
    host: spec.host,
    displayName: spec.displayName ?? metadata.name,
    roles: spec.roles,
  }));

const clientResourceSchema = z
  .object({
    metadata: z.object({ name: z.string() }),
    spec: z.object({
      type: z.enum(["public", "service"]),
      redirectUris: z.array(z.string().min(1).max(2048)).max(32).default([]),
      grantTypes: z
        .array(
          z.enum([
            "authorization_code",
            "refresh_token",
            "urn:ietf:params:oauth:grant-type:device_code",
          ]),
        )
        .max(3)
        .default([]),
      apps: z.array(z.string().min(1).max(253)).max(64).default([]),
      jwks: z
        .object({
          keys: z
            .array(
              z.looseObject({
                kty: z.string(),
                kid: z.string().exactOptional(),
              }),
            )
            .min(1)
            .max(16),
        })
        .optional(),
      grants: z
        .array(
          z.object({
            app: z.string().min(1).max(253),
            roles: z.array(roleNameSchema).min(1).max(64),
          }),
        )
        .max(64)
        .default([]),
    }),
  })
  .transform(({ metadata, spec }): DeclaredClient => ({
    name: metadata.name,
    type: spec.type,
    redirectUris: spec.redirectUris,
    grantTypes: spec.grantTypes,
    apps: spec.apps,
    jwks: spec.jwks?.keys ?? [],
    grants: spec.grants,
  }));

interface ListedResource {
  readonly ref: KubernetesResourceRef;
  readonly generation: number;
  readonly status: KubernetesStatus | undefined;
}

type ListedResources = Map<string, ListedResource[]>;

function toListedResource({
  metadata,
  status,
}: KubernetesResource): ListedResource {
  const { namespace, name, generation } = metadata;
  return { ref: { namespace, name }, generation, status };
}

function readDeclared<T>(
  resources: KubernetesResource[],
  schema: z.ZodType<T>,
): { declared: T[]; listed: ListedResources } {
  const declared: T[] = [];
  const listed: ListedResources = new Map();
  for (const resource of resources) {
    const parsed = schema.safeParse(resource);
    if (!parsed.success) {
      continue;
    }
    declared.push(parsed.data);
    const { name } = resource.metadata;
    listed.set(name, [...(listed.get(name) ?? []), toListedResource(resource)]);
  }
  return { declared, listed };
}

export class KubernetesDeclaredRegistryRepo implements DeclaredRegistryRepo {
  private listedApps: ListedResources = new Map();
  private listedClients: ListedResources = new Map();

  constructor(private readonly source: KubernetesSource) {}

  async listApps(): Promise<DeclaredApp[]> {
    const { declared, listed } = readDeclared(
      await this.source.listApps(),
      appResourceSchema,
    );
    this.listedApps = listed;
    return declared;
  }

  async listClients(): Promise<DeclaredClient[]> {
    const { declared, listed } = readDeclared(
      await this.source.listClients(),
      clientResourceSchema,
    );
    this.listedClients = listed;
    return declared;
  }

  writeAppStatus(name: string, status: SyncStatus): Promise<void> {
    return this.writeStatus(this.listedApps.get(name) ?? [], status);
  }

  writeClientStatus(name: string, status: SyncStatus): Promise<void> {
    return this.writeStatus(this.listedClients.get(name) ?? [], status);
  }

  private writeStatus(
    resources: ListedResource[],
    status: SyncStatus,
  ): Promise<void> {
    return Promise.reject(
      new Error(
        `Writing ${status.outcome} status to ${String(resources.length)} resources is not implemented`,
      ),
    );
  }
}
