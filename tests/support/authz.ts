import type { AuthResource } from "@insaeng/auth";
import {
  Forbidden,
  type AssertCanInput,
  type AssertCanUseCase,
} from "@insaeng/auth/domain";
import type { Action } from "../../src/domain/authz/authz-entity.js";

export class FakeAssertCan implements AssertCanUseCase<Action, AuthResource> {
  readonly checks: AssertCanInput<Action, AuthResource>[] = [];

  constructor(private readonly verdict: "allow" | "deny" = "allow") {}

  execute(check: AssertCanInput<Action, AuthResource>): Promise<void> {
    this.checks.push(check);
    return this.verdict === "allow"
      ? Promise.resolve()
      : Promise.reject(new Forbidden(check.action));
  }
}
