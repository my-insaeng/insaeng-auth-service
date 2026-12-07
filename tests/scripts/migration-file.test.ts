import { describe, expect, it } from "vitest";
import { migrationFileContent } from "../../scripts/migration-file.js";

describe("migrationFileContent", () => {
  it("prepends transaction-scoped timeouts and a blank line to the plan", () => {
    const plan = "CREATE TABLE widgets (id int);";

    expect(migrationFileContent(plan)).toBe(
      [
        "SET LOCAL lock_timeout = '5s';",
        "SET LOCAL statement_timeout = '30s';",
        "",
        "CREATE TABLE widgets (id int);",
        "",
      ].join("\n"),
    );
  });
});
