import { describe, expect, it } from "vitest";
import { unsupportedPrompts } from "../../../src/domain/auth-endpoints/auth-endpoint-entity.js";

describe("unsupportedPrompts", () => {
  it.each(["login", "none", "consent", "login consent", ""])(
    "accepts prompt=%j",
    (prompt) => {
      expect(unsupportedPrompts(prompt)).toEqual([]);
    },
  );

  it.each([
    ["create", ["create"]],
    ["select_account", ["select_account"]],
    ["login  unknown", ["unknown"]],
  ])("refuses the unsupported values in prompt=%j", (prompt, refused) => {
    expect(unsupportedPrompts(prompt)).toEqual(refused);
  });
});
