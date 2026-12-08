import { describe, expect, it } from "vitest";
import { KubernetesDeclaredRegistryRepo } from "../../../src/data/registry/declared-registry-repo.js";
import type {
  KubernetesResource,
  KubernetesResourceRef,
  KubernetesSource,
  KubernetesStatus,
} from "../../../src/data/sources/kubernetes/kubernetes-source.js";

interface StatusPatch {
  ref: KubernetesResourceRef;
  status: KubernetesStatus;
}

class FakeKubernetesSource implements KubernetesSource {
  readonly appPatches: StatusPatch[] = [];
  readonly clientPatches: StatusPatch[] = [];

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

  patchAppStatus(
    ref: KubernetesResourceRef,
    status: KubernetesStatus,
  ): Promise<void> {
    this.appPatches.push({ ref, status });
    return Promise.resolve();
  }

  patchClientStatus(
    ref: KubernetesResourceRef,
    status: KubernetesStatus,
  ): Promise<void> {
    this.clientPatches.push({ ref, status });
    return Promise.resolve();
  }
}

const now = "2026-12-07T12:00:00.000Z";
const earlier = "2026-12-01T00:00:00.000Z";
const notesSpec = {
  host: "notes.apps.example.test",
  roles: [{ name: "reader" }],
};

function aResource(
  name: string,
  spec: Record<string, unknown>,
  { namespace = "notes", generation = 1, status = {} } = {},
): KubernetesResource {
  return { metadata: { namespace, name, generation }, spec, status };
}

function aStatus({
  ready = "True",
  reason = "Synced",
  message = "Synced to the registry",
  lastTransitionTime = now,
  generation = 1,
  inertGrants = 0,
} = {}): KubernetesStatus {
  return {
    observedGeneration: generation,
    inertGrants,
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

async function listedRepo(source: FakeKubernetesSource) {
  const repo = new KubernetesDeclaredRegistryRepo(source, () => new Date(now));
  await repo.listApps();
  await repo.listClients();
  return repo;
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

  it("skips a resource whose spec does not parse and marks it invalid", async () => {
    const source = new FakeKubernetesSource(
      [aResource("broken", { host: "broken.example.test", roles: [] })],
      [aResource("odd", { type: "confidential" }, { generation: 3 })],
    );
    const repo = new KubernetesDeclaredRegistryRepo(source);

    await expect(repo.listApps()).resolves.toEqual([]);
    await expect(repo.listClients()).resolves.toEqual([]);

    expect(source.appPatches).toMatchObject([
      {
        ref: { namespace: "notes", name: "broken" },
        status: {
          observedGeneration: 1,
          inertGrants: 0,
          conditions: [
            { type: "Ready", status: "False", reason: "InvalidSpec" },
          ],
        },
      },
    ]);
    expect(JSON.stringify(source.appPatches)).toContain("spec.roles");
    expect(source.clientPatches).toMatchObject([
      {
        status: {
          conditions: [{ reason: "InvalidSpec", observedGeneration: 3 }],
        },
      },
    ]);
  });

  it("writes a ready status to every listed resource with the name", async () => {
    const source = new FakeKubernetesSource([
      aResource("notes", notesSpec, { generation: 2 }),
      aResource("notes", notesSpec, { namespace: "other", generation: 5 }),
      aResource("tasks", notesSpec),
    ]);
    const repo = await listedRepo(source);

    await repo.writeAppStatus("notes", { outcome: "ready", inertGrants: 2 });

    expect(source.appPatches).toEqual([
      {
        ref: { namespace: "notes", name: "notes" },
        status: aStatus({ generation: 2, inertGrants: 2 }),
      },
      {
        ref: { namespace: "other", name: "notes" },
        status: aStatus({ generation: 5, inertGrants: 2 }),
      },
    ]);
  });

  it("writes a conflict as Ready False with its reason and message", async () => {
    const source = new FakeKubernetesSource(
      [],
      [aResource("cli", { type: "public", apps: ["tasks"] })],
    );
    const repo = await listedRepo(source);

    await repo.writeClientStatus("cli", {
      outcome: "conflict",
      reason: "UnknownApp",
      message: "app tasks is not declared",
      inertGrants: 1,
    });

    expect(source.clientPatches).toEqual([
      {
        ref: { namespace: "notes", name: "cli" },
        status: aStatus({
          ready: "False",
          reason: "UnknownApp",
          message: "app tasks is not declared",
          inertGrants: 1,
        }),
      },
    ]);
  });

  it("keeps the transition time while Ready keeps its status", async () => {
    const status = aStatus({ lastTransitionTime: earlier });
    const source = new FakeKubernetesSource([
      aResource("notes", notesSpec, { status }),
    ]);
    const repo = await listedRepo(source);

    await repo.writeAppStatus("notes", { outcome: "ready", inertGrants: 0 });
    await repo.writeAppStatus("notes", { outcome: "ready", inertGrants: 3 });

    expect(source.appPatches.map((patch) => patch.status)).toEqual([
      aStatus({ lastTransitionTime: earlier, inertGrants: 3 }),
    ]);
  });

  it("moves the transition time when Ready changes status", async () => {
    const status = aStatus({ ready: "False", lastTransitionTime: earlier });
    const source = new FakeKubernetesSource([
      aResource("notes", notesSpec, { status }),
    ]);
    const repo = await listedRepo(source);

    await repo.writeAppStatus("notes", { outcome: "ready", inertGrants: 0 });

    expect(source.appPatches.map((patch) => patch.status)).toEqual([aStatus()]);
  });

  it("ignores status for a name that was not listed", async () => {
    const source = new FakeKubernetesSource();
    const repo = await listedRepo(source);

    await repo.writeAppStatus("gone", { outcome: "ready", inertGrants: 0 });
    await repo.writeClientStatus("gone", { outcome: "ready", inertGrants: 0 });

    expect(source.appPatches).toEqual([]);
    expect(source.clientPatches).toEqual([]);
  });
});
