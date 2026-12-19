import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FsJsonFileSource } from "../../../../src/data/sources/file/json-file-source.js";

const settingsSchema = z.strictObject({
  name: z.string(),
  retries: z.number().int().default(3),
});

async function fileWith(contents: string): Promise<string> {
  const path = join(await mkdtemp(join(tmpdir(), "json-file-")), "file.json");
  await writeFile(path, contents);
  return path;
}

describe("FsJsonFileSource", () => {
  const source = new FsJsonFileSource();

  it("reads a file as the schema's output", async () => {
    const path = await fileWith(JSON.stringify({ name: "notes" }));

    expect(await source.read(path, settingsSchema)).toEqual({
      name: "notes",
      retries: 3,
    });
  });

  it("refuses a file that is not JSON", async () => {
    const path = await fileWith("{ name: ");

    await expect(source.read(path, settingsSchema)).rejects.toThrow(
      `File ${path} is not valid JSON`,
    );
  });

  it("refuses a file that does not match the schema", async () => {
    const path = await fileWith(JSON.stringify({ name: 1, extra: true }));

    const read = source.read(path, settingsSchema);

    await expect(read).rejects.toThrow(
      `File ${path} does not match its schema`,
    );
    await expect(read).rejects.toThrow(/at name/);
  });

  it("refuses a file that does not exist", async () => {
    await expect(
      source.read(join(tmpdir(), "missing", "file.json"), settingsSchema),
    ).rejects.toThrow(/ENOENT/);
  });
});
