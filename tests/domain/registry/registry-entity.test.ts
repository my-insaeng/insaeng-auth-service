import { describe, expect, it } from "vitest";
import { appIdentity } from "../../../src/domain/registry/registry-entity.js";

describe("appIdentity", () => {
  it("prefixes the host with https://", () => {
    expect(appIdentity("notes.apps.jaewonyang.com")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
  });

  it("drops trailing slashes and dots", () => {
    expect(appIdentity("notes.apps.jaewonyang.com/")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
    expect(appIdentity("notes.apps.jaewonyang.com.")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
  });

  it("lowercases and trims the host", () => {
    expect(appIdentity("  Notes.Apps.JaewonYang.com ")).toBe(
      "https://notes.apps.jaewonyang.com",
    );
  });
});
