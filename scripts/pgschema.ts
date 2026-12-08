import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { arch, pid, platform } from "node:process";
import { fileURLToPath } from "node:url";

const pgschemaVersion = "1.15.0";

const sha256ByTarget: Readonly<Record<string, string>> = {
  "darwin-amd64":
    "1447fb5a11344cd2643d7a81ccbb7f0ca9a0ca1c2ff3b8c74bbb03a62117da06",
  "darwin-arm64":
    "00561da57be0f185b1ea67b2328db233a394ed172478998db7dfd65b8400c07f",
  "linux-amd64":
    "51a5315cf8f27ab8bc3379aa29f0a8eed1aa73b8fa7e1f4fb1f1e303bc6481bb",
  "linux-arm64":
    "b9372db102c048e65f56ffe3294b2a6d8fab197db58a963da2d6fa659085e599",
};

const releaseArchByNodeArch: Partial<Record<NodeJS.Architecture, string>> = {
  x64: "amd64",
  arm64: "arm64",
};

export const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const cacheDir = path.join(repoRoot, ".cache", "pgschema");

function currentTarget(): { target: string; sha256: string } {
  const target = `${platform}-${releaseArchByNodeArch[arch] ?? arch}`;
  const sha256 = sha256ByTarget[target];
  if (sha256 === undefined) {
    throw new Error(
      `pgschema ${pgschemaVersion} has no pinned binary for ${target}`,
    );
  }
  return { target, sha256 };
}

function sha256Of(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function readIfPresent(file: string): Promise<Buffer | undefined> {
  try {
    return await readFile(file);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Downloading ${url} failed with HTTP ${String(response.status)}`,
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function pgschemaBinary(): Promise<string> {
  const { target, sha256 } = currentTarget();
  const assetName = `pgschema-${pgschemaVersion}-${target}`;
  const binary = path.join(cacheDir, assetName);

  const cached = await readIfPresent(binary);
  if (cached !== undefined && sha256Of(cached) === sha256) {
    return binary;
  }

  const url = `https://github.com/pgplex/pgschema/releases/download/v${pgschemaVersion}/${assetName}`;
  const bytes = await download(url);
  const actual = sha256Of(bytes);
  if (actual !== sha256) {
    throw new Error(
      `${assetName} has sha256 ${actual}, but ${sha256} is pinned`,
    );
  }

  await mkdir(cacheDir, { recursive: true });
  const partial = `${binary}.${String(pid)}.partial`;
  await writeFile(partial, bytes, { mode: 0o755 });
  await rename(partial, binary);
  return binary;
}
