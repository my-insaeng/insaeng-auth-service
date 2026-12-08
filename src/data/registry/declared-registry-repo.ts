import { isDeepStrictEqual } from "node:util";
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

const previousStatusSchema = z.object({
  conditions: z.array(
    z.object({
      type: z.string(),
      status: z.string(),
      lastTransitionTime: z.string(),
    }),
  ),
});

type StatusPatch = (
  ref: KubernetesResourceRef,
  status: KubernetesStatus,
) => Promise<void>;

interface ListedResource {
  readonly ref: KubernetesResourceRef;
  readonly generation: number;
  status: KubernetesStatus | undefined;
}

type ListedResources = Map<string, ListedResource[]>;

function toListedResource({
  metadata,
  status,
}: KubernetesResource): ListedResource {
  const { namespace, name, generation } = metadata;
  return { ref: { namespace, name }, generation, status };
}

function previousReadyCondition(status: KubernetesStatus | undefined) {
  const parsed = previousStatusSchema.safeParse(status);
  return parsed.success
    ? parsed.data.conditions.find((condition) => condition.type === "Ready")
    : undefined;
}

export class KubernetesDeclaredRegistryRepo implements DeclaredRegistryRepo {
  private listedApps: ListedResources = new Map();
  private listedClients: ListedResources = new Map();

  constructor(
    private readonly source: KubernetesSource,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async listApps(): Promise<DeclaredApp[]> {
    const { declared, listed } = await this.read(
      await this.source.listApps(),
      appResourceSchema,
      this.patchAppStatus,
    );
    this.listedApps = listed;
    return declared;
  }

  async listClients(): Promise<DeclaredClient[]> {
    const { declared, listed } = await this.read(
      await this.source.listClients(),
      clientResourceSchema,
      this.patchClientStatus,
    );
    this.listedClients = listed;
    return declared;
  }

  writeAppStatus(name: string, status: SyncStatus): Promise<void> {
    return this.writeStatuses(
      this.listedApps.get(name) ?? [],
      status,
      this.patchAppStatus,
    );
  }

  writeClientStatus(name: string, status: SyncStatus): Promise<void> {
    return this.writeStatuses(
      this.listedClients.get(name) ?? [],
      status,
      this.patchClientStatus,
    );
  }

  private readonly patchAppStatus: StatusPatch = (ref, status) =>
    this.source.patchAppStatus(ref, status);

  private readonly patchClientStatus: StatusPatch = (ref, status) =>
    this.source.patchClientStatus(ref, status);

  private async read<T>(
    resources: KubernetesResource[],
    schema: z.ZodType<T>,
    patch: StatusPatch,
  ): Promise<{ declared: T[]; listed: ListedResources }> {
    const declared: T[] = [];
    const listed: ListedResources = new Map();
    for (const resource of resources) {
      const parsed = schema.safeParse(resource);
      if (!parsed.success) {
        await this.writeStatus(
          toListedResource(resource),
          {
            outcome: "conflict",
            reason: "InvalidSpec",
            message: z.prettifyError(parsed.error),
            inertGrants: 0,
          },
          patch,
        );
        continue;
      }
      declared.push(parsed.data);
      const { name } = resource.metadata;
      listed.set(name, [
        ...(listed.get(name) ?? []),
        toListedResource(resource),
      ]);
    }
    return { declared, listed };
  }

  private async writeStatuses(
    resources: ListedResource[],
    status: SyncStatus,
    patch: StatusPatch,
  ): Promise<void> {
    for (const resource of resources) {
      await this.writeStatus(resource, status, patch);
    }
  }

  private async writeStatus(
    resource: ListedResource,
    status: SyncStatus,
    patch: StatusPatch,
  ): Promise<void> {
    const body = this.statusBody(resource, status);
    if (isDeepStrictEqual(body, resource.status)) {
      return;
    }
    await patch(resource.ref, body);
    resource.status = body;
  }

  private statusBody(
    { generation, status: previous }: ListedResource,
    status: SyncStatus,
  ): KubernetesStatus {
    const ready = status.outcome === "ready" ? "True" : "False";
    const previousReady = previousReadyCondition(previous);
    const lastTransitionTime =
      previousReady?.status === ready
        ? previousReady.lastTransitionTime
        : this.now().toISOString();
    const { reason, message } =
      status.outcome === "ready"
        ? { reason: "Synced", message: "Synced to the registry" }
        : status;
    return {
      observedGeneration: generation,
      inertGrants: status.inertGrants,
      conditions: [
        {
          type: "Ready",
          status: ready,
          reason,
          message,
          lastTransitionTime,
          observedGeneration: generation,
        },
      ],
    };
  }
}
