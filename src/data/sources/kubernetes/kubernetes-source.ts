import {
  CustomObjectsApi,
  KubeConfig,
  PatchStrategy,
  setHeaderOptions,
} from "@kubernetes/client-node";
import { z } from "zod";

const group = "insaeng.jaewonyang.com";
const version = "v1alpha1";

const resourceSchema = z.object({
  metadata: z.object({
    namespace: z.string(),
    name: z.string(),
    generation: z.number().int(),
  }),
  spec: z.record(z.string(), z.unknown()),
  status: z.record(z.string(), z.unknown()).optional(),
});

const resourceListSchema = z.object({ items: z.array(resourceSchema) });

export type KubernetesResource = z.infer<typeof resourceSchema>;

export type KubernetesStatus = Record<string, unknown>;

export interface KubernetesResourceRef {
  namespace: string;
  name: string;
}

export interface KubernetesSource {
  listApps(): Promise<KubernetesResource[]>;
  listClients(): Promise<KubernetesResource[]>;
  patchAppStatus(
    ref: KubernetesResourceRef,
    status: KubernetesStatus,
  ): Promise<void>;
  patchClientStatus(
    ref: KubernetesResourceRef,
    status: KubernetesStatus,
  ): Promise<void>;
}

export interface ClientNodeKubernetesSourceOptions {
  kubeConfig?: KubeConfig;
}

function loadKubeConfig(): KubeConfig {
  const kubeConfig = new KubeConfig();
  if (process.env.KUBERNETES_SERVICE_HOST) {
    kubeConfig.loadFromCluster();
  } else {
    kubeConfig.loadFromDefault();
  }
  return kubeConfig;
}

export class ClientNodeKubernetesSource implements KubernetesSource {
  private api: CustomObjectsApi | undefined;

  constructor(
    private readonly options: ClientNodeKubernetesSourceOptions = {},
  ) {}

  listApps(): Promise<KubernetesResource[]> {
    return this.list("apps");
  }

  listClients(): Promise<KubernetesResource[]> {
    return this.list("clients");
  }

  patchAppStatus(
    ref: KubernetesResourceRef,
    status: KubernetesStatus,
  ): Promise<void> {
    return this.patchStatus("apps", ref, status);
  }

  patchClientStatus(
    ref: KubernetesResourceRef,
    status: KubernetesStatus,
  ): Promise<void> {
    return this.patchStatus("clients", ref, status);
  }

  private async list(plural: string): Promise<KubernetesResource[]> {
    const response: unknown =
      await this.customObjectsApi().listCustomObjectForAllNamespaces({
        group,
        version,
        resourcePlural: plural,
      });
    return resourceListSchema.parse(response).items;
  }

  private async patchStatus(
    plural: string,
    { namespace, name }: KubernetesResourceRef,
    status: KubernetesStatus,
  ): Promise<void> {
    await this.customObjectsApi().patchNamespacedCustomObjectStatus(
      { group, version, namespace, plural, name, body: { status } },
      setHeaderOptions("Content-Type", PatchStrategy.MergePatch),
    );
  }

  private customObjectsApi(): CustomObjectsApi {
    this.api ??= (this.options.kubeConfig ?? loadKubeConfig()).makeApiClient(
      CustomObjectsApi,
    );
    return this.api;
  }
}
