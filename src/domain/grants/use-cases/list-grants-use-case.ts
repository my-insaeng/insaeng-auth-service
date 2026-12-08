import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  grantLedgerResource,
  type Action,
  type GrantLedgerResource,
} from "../../authz/authz-entity.js";
import type { Grant, GrantSubject } from "../grant-entity.js";
import type { GrantsRepo } from "../grants-repo.js";

export interface ListGrantsInput {
  caller: Principal;
  app?: string;
  subject?: GrantSubject;
}

export interface ListGrantsUseCase {
  execute(input: ListGrantsInput): Promise<Grant[]>;
}

export class ListGrantsUseCaseImpl implements ListGrantsUseCase {
  constructor(
    private readonly grants: GrantsRepo,
    private readonly assertCan: AssertCanUseCase<Action, GrantLedgerResource>,
  ) {}

  async execute({ caller, app, subject }: ListGrantsInput): Promise<Grant[]> {
    await this.assertCan.execute({
      principal: caller,
      action: "grants:read",
      resource: grantLedgerResource(),
    });
    if (subject !== undefined) {
      const grants = await this.grants.listBySubject(subject);
      return app === undefined
        ? grants
        : grants.filter((grant) => grant.app === app);
    }
    return app === undefined
      ? this.grants.listAll()
      : this.grants.listByApp(app);
  }
}
