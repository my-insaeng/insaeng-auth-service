import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  grantLedgerResource,
  type Action,
  type GrantLedgerResource,
} from "../../authz/authz-entity.js";
import type { Grant } from "../grant-entity.js";
import type { GrantsRepo } from "../grants-repo.js";

export interface ListGrantsInput {
  caller: Principal;
}

export interface ListGrantsUseCase {
  execute(input: ListGrantsInput): Promise<Grant[]>;
}

export class ListGrantsUseCaseImpl implements ListGrantsUseCase {
  constructor(
    private readonly grants: GrantsRepo,
    private readonly assertCan: AssertCanUseCase<Action, GrantLedgerResource>,
  ) {}

  async execute({ caller }: ListGrantsInput): Promise<Grant[]> {
    await this.assertCan.execute({
      principal: caller,
      action: "grants:read",
      resource: grantLedgerResource(),
    });
    return this.grants.listAll();
  }
}
