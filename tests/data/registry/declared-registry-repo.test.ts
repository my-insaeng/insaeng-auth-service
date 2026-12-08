import { describe, expect, it } from "vitest";
import { KubernetesDeclaredRegistryRepo } from "../../../src/data/registry/declared-registry-repo.js";
import type {
  KubernetesResource,
  KubernetesSource,
} from "../../../src/data/sources/kubernetes/kubernetes-source.js";

class FakeKubernetesSource implements KubernetesSource {
  constructor(
    private readonly apps: KubernetesResource[] = [],
    private readonly clients: KubernetesResource[] = [],
  ) {}

  listApps(): Promise<KubernetesResource[]> {
    return Promise.resolve(this.apps);
  }

  listClients(): Promise<KubernetesResource[]> {
    return Promise.resolve(this.clients);
  }

  patchAppStatus(): Promise<void> {
    return Promise.reject(new Error("unexpected status patch"));
  }

  patchClientStatus(): Promise<void> {
    return Promise.reject(new Error("unexpected status patch"));
  }
}

const notesSpec = {
  host: "notes.apps.example.test",
  roles: [{ name: "reader" }],
};

function aResource(
  name: string,
  spec: Record<string, unknown>,
): KubernetesResource {
  return { metadata: { namespace: "notes", name, generation: 1 }, spec };
}

describe("KubernetesDeclaredRegistryRepo", () => {
  it("lists apps named after their resource with defaults filled in", async () => {
    const source = new FakeKubernetesSource([
      aResource("notes", notesSpec),
      aResource("tasks", {
        host: "tasks.apps.example.test",
        displayName: "Tasks",
        roles: [{ name: "writer", description: "Writes tasks" }],
      }),
    ]);

    await expect(
      new KubernetesDeclaredRegistryRepo(source).listApps(),
    ).resolves.toEqual([
      {
        name: "notes",
        host: "notes.apps.example.test",
        displayName: "notes",
        roles: [{ name: "reader", description: "" }],
      },
      {
        name: "tasks",
        host: "tasks.apps.example.test",
        displayName: "Tasks",
        roles: [{ name: "writer", description: "Writes tasks" }],
      },
    ]);
  });

  it("lists public and service clients with omitted lists empty", async () => {
    const key = { kty: "OKP", crv: "Ed25519", x: "abc", kid: "k1" };
    const grants = [{ app: "notes", roles: ["reader"] }];
    const deviceCode = "urn:ietf:params:oauth:grant-type:device_code";
    const source = new FakeKubernetesSource(
      [],
      [
        aResource("cli", {
          type: "public",
          apps: ["notes"],
          grantTypes: [deviceCode],
        }),
        aResource("backup", { type: "service", jwks: { keys: [key] }, grants }),
      ],
    );

    await expect(
      new KubernetesDeclaredRegistryRepo(source).listClients(),
    ).resolves.toEqual([
      {
        name: "cli",
        type: "public",
        redirectUris: [],
        grantTypes: [deviceCode],
        apps: ["notes"],
        jwks: [],
        grants: [],
      },
      {
        name: "backup",
        type: "service",
        redirectUris: [],
        grantTypes: [],
        apps: [],
        jwks: [key],
        grants,
      },
    ]);
  });

  it("skips a resource whose spec does not parse", async () => {
    const source = new FakeKubernetesSource(
      [
        aResource("broken", { host: "broken.example.test", roles: [] }),
        aResource("notes", notesSpec),
      ],
      [aResource("odd", { type: "confidential" })],
    );
    const repo = new KubernetesDeclaredRegistryRepo(source);

    await expect(repo.listApps()).resolves.toMatchObject([{ name: "notes" }]);
    await expect(repo.listClients()).resolves.toEqual([]);
  });
});
