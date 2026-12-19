import { readFile } from "node:fs/promises";
import { z } from "zod";

export interface JsonFileSource {
  read<T>(path: string, schema: z.ZodType<T>): Promise<T>;
}

function parseJson(path: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      `File ${path} is not valid JSON: ${(error as Error).message}`,
      { cause: error },
    );
  }
}

export class FsJsonFileSource implements JsonFileSource {
  async read<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const json = parseJson(path, await readFile(path, "utf8"));
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error(
        `File ${path} does not match its schema:\n${z.prettifyError(parsed.error)}`,
      );
    }
    return parsed.data;
  }
}
