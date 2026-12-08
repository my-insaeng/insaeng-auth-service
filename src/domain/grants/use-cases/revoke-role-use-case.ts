import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  grantLedgerResource,
  type Action,
  type GrantLedgerResource,
} from "../../authz/authz-entity.js";
import { requireUserSubject, type Grant } from "../grant-entity.js";
import type { GrantsRepo } from "../grants-repo.js";

export interface RevokeRoleInput extends Grant {
  caller: Principal;
}

export interface RevokeRoleUseCase {
  execute(input: RevokeRoleInput): Promise<void>;
}

export class RevokeRoleUseCaseImpl implements RevokeRoleUseCase {
  constructor(
    private readonly grants: GrantsRepo,
    private readonly assertCan: AssertCanUseCase<Action, GrantLedgerResource>,
  ) {}

  async execute({ caller, ...grant }: RevokeRoleInput): Promise<void> {
    await this.assertCan.execute({
      principal: caller,
      action: "grants:write",
      resource: grantLedgerResource(),
    });
    requireUserSubject(grant.subject);
    await this.grants.remove(grant);
  }
}
