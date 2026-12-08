import { describe, expect, it } from "vitest";
import {
  isStale,
  normaliseSchema,
  parseMode,
} from "../../scripts/auth-schema.js";

describe("parseMode", () => {
  it("writes the schema by default", () => {
    expect(parseMode([])).toBe("write");
  });

  it("checks the schema with --check", () => {
    expect(parseMode(["--check"])).toBe("check");
  });

  it("rejects unknown arguments", () => {
    expect(() => parseMode(["--chek"])).toThrow("Unknown option '--chek'");
  });
});

describe("normaliseSchema", () => {
  it("strips trailing whitespace and ends with one newline", () => {
    expect(
      normaliseSchema('\ncreate table "a" ();  \n\ncreate table "b" ();'),
    ).toBe('create table "a" ();\n\ncreate table "b" ();\n');
  });

  it("leaves normalised output unchanged", () => {
    const schema = 'create table "a" ();\n';

    expect(normaliseSchema(schema)).toBe(schema);
  });
});

describe("isStale", () => {
  const generated = 'create table "a" ();\n';

  it("is fresh when the committed schema matches", () => {
    expect(isStale(generated, generated)).toBe(false);
  });

  it("is stale when the committed schema differs", () => {
    expect(isStale('create table "b" ();\n', generated)).toBe(true);
  });

  it("is stale when no schema is committed", () => {
    expect(isStale(undefined, generated)).toBe(true);
  });
});
