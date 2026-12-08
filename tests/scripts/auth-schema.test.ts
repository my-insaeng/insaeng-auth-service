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
  const cliOutput = [
    'create table "a" ("id" text not null primary key, "bId" text not null references "b" ("id") on delete cascade);',
    "",
    'create index "a_bId_idx" on "a" ("bId");',
  ].join("\n");

  const formatted = [
    'CREATE TABLE "a" (',
    '    "id" text NOT NULL PRIMARY KEY,',
    '    "bId" text NOT NULL REFERENCES "b" ("id") ON DELETE CASCADE',
    ");",
    "",
    'CREATE INDEX "a_bId_idx" ON "a" ("bId");',
    "",
  ].join("\n");

  it("puts one column per line with upper-case keywords and one final newline", () => {
    expect(normaliseSchema(cliOutput)).toBe(formatted);
  });

  it("leaves normalised output unchanged", () => {
    expect(normaliseSchema(formatted)).toBe(formatted);
  });
});

describe("isStale", () => {
  const generated = 'CREATE TABLE "a" ();\n';

  it("is fresh when the committed schema matches", () => {
    expect(isStale(generated, generated)).toBe(false);
  });

  it("is stale when the committed schema differs", () => {
    expect(isStale('CREATE TABLE "b" ();\n', generated)).toBe(true);
  });

  it("is stale when no schema is committed", () => {
    expect(isStale(undefined, generated)).toBe(true);
  });
});
