import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KubeConfig } from "@kubernetes/client-node";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";
import { ClientNodeKubernetesSource } from "../../../../src/data/sources/kubernetes/kubernetes-source.js";

interface RecordedRequest {
  method: string;
  path: string;
  contentType: string | undefined;
  authorization: string | undefined;
  body: unknown;
}

const apiPath = "/apis/insaeng.jaewonyang.com/v1alpha1";
const requests: RecordedRequest[] = [];
const responses = new Map<string, unknown>();

const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString();
    const method = req.method ?? "";
    const path = new URL(req.url ?? "", "http://stub").pathname;
    requests.push({
      method,
      path,
      contentType: req.headers["content-type"],
      authorization: req.headers.authorization,
      body: text ? JSON.parse(text) : undefined,
    });
    const key = `${method} ${path}`;
    const found = responses.has(key);
    res.writeHead(found ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(found ? responses.get(key) : { kind: "Status" }));
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const serverUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  requests.length = 0;
  responses.clear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function writeKubeConfig(currentContext?: string): Promise<string> {
  const file = join(await mkdtemp(join(tmpdir(), "kubeconfig-")), "config");
  await writeFile(
    file,
    JSON.stringify({
      apiVersion: "v1",
      kind: "Config",
      clusters: [
        {
          name: "local",
          cluster: { server: serverUrl, "insecure-skip-tls-verify": true },
        },
      ],
      users: [{ name: "local", user: { token: "local-token" } }],
      contexts: [
        { name: "local", context: { cluster: "local", user: "local" } },
      ],
      ...(currentContext && { "current-context": currentContext }),
    }),
  );
  return file;
}

function stubKubeConfig(): KubeConfig {
  const kubeConfig = new KubeConfig();
  kubeConfig.loadFromOptions({
    clusters: [{ name: "stub", server: serverUrl, skipTLSVerify: true }],
    users: [{ name: "stub", token: "stub-token" }],
    contexts: [{ name: "stub", cluster: "stub", user: "stub" }],
    currentContext: "stub",
  });
  return kubeConfig;
}

const source = new ClientNodeKubernetesSource({ kubeConfig: stubKubeConfig() });

function resource(namespace: string, name: string) {
  return {
    apiVersion: "insaeng.jaewonyang.com/v1alpha1",
    metadata: { namespace, name, generation: 2, uid: `${name}-uid` },
    spec: { host: `${name}.apps.jaewonyang.com` },
    status: { inertGrants: 0 },
  };
}

describe("ClientNodeKubernetesSource", () => {
  it("lists apps across all namespaces", async () => {
    responses.set(`GET ${apiPath}/apps`, {
      items: [resource("notes", "notes"), resource("todos", "todos")],
    });

    const apps = await source.listApps();

    expect(apps).toEqual([
      {
        metadata: { namespace: "notes", name: "notes", generation: 2 },
        spec: { host: "notes.apps.jaewonyang.com" },
        status: { inertGrants: 0 },
      },
      {
        metadata: { namespace: "todos", name: "todos", generation: 2 },
        spec: { host: "todos.apps.jaewonyang.com" },
        status: { inertGrants: 0 },
      },
    ]);
  });

  it("lists clients across all namespaces", async () => {
    responses.set(`GET ${apiPath}/clients`, {
      items: [
        {
          metadata: { namespace: "cli", name: "cli", generation: 1 },
          spec: { type: "public" },
        },
      ],
    });

    const clients = await source.listClients();

    expect(clients).toEqual([
      {
        metadata: { namespace: "cli", name: "cli", generation: 1 },
        spec: { type: "public" },
      },
    ]);
  });

  it("throws when a listed resource is malformed", async () => {
    responses.set(`GET ${apiPath}/apps`, {
      items: [{ metadata: { name: "notes" }, spec: {} }],
    });

    await expect(source.listApps()).rejects.toThrow(z.ZodError);
  });

  it("throws when the API rejects the request", async () => {
    await expect(source.listClients()).rejects.toThrow();
  });

  it("merge-patches an app's status subresource", async () => {
    const path = `${apiPath}/namespaces/notes/apps/notes/status`;
    responses.set(`PATCH ${path}`, resource("notes", "notes"));
    const status = { observedGeneration: 2, inertGrants: 1 };

    await source.patchAppStatus({ namespace: "notes", name: "notes" }, status);

    expect(requests).toEqual([
      {
        method: "PATCH",
        path,
        contentType: "application/merge-patch+json",
        authorization: "Bearer stub-token",
        body: { status },
      },
    ]);
  });

  it("merge-patches a client's status subresource", async () => {
    const path = `${apiPath}/namespaces/cli/clients/cli/status`;
    responses.set(`PATCH ${path}`, resource("cli", "cli"));
    const status = { inertGrants: 0 };

    await source.patchClientStatus({ namespace: "cli", name: "cli" }, status);

    expect(requests).toMatchObject([
      {
        method: "PATCH",
        path,
        contentType: "application/merge-patch+json",
        body: { status },
      },
    ]);
  });

  it("loads the default kubeconfig outside a cluster", async () => {
    vi.stubEnv("KUBECONFIG", await writeKubeConfig("local"));
    vi.stubEnv("KUBERNETES_SERVICE_HOST", "");
    responses.set(`GET ${apiPath}/apps`, { items: [] });

    await expect(new ClientNodeKubernetesSource().listApps()).resolves.toEqual(
      [],
    );
    expect(requests).toMatchObject([{ authorization: "Bearer local-token" }]);
  });

  it("reads no kubeconfig until the first call", async () => {
    vi.stubEnv("KUBECONFIG", await writeKubeConfig());
    vi.stubEnv("KUBERNETES_SERVICE_HOST", "");
    const loadFromDefault = vi.spyOn(KubeConfig.prototype, "loadFromDefault");

    const lazySource = new ClientNodeKubernetesSource();

    expect(loadFromDefault).not.toHaveBeenCalled();
    await expect(lazySource.listApps()).rejects.toThrow("No active cluster!");
    expect(loadFromDefault).toHaveBeenCalledOnce();
  });

  it("loads the kubeconfig again on the next call after a failed load", async () => {
    vi.stubEnv("KUBECONFIG", await writeKubeConfig());
    vi.stubEnv("KUBERNETES_SERVICE_HOST", "");
    responses.set(`GET ${apiPath}/clients`, { items: [] });
    const lazySource = new ClientNodeKubernetesSource();
    await expect(lazySource.listClients()).rejects.toThrow();

    vi.stubEnv("KUBECONFIG", await writeKubeConfig("local"));

    await expect(lazySource.listClients()).resolves.toEqual([]);
  });
});
