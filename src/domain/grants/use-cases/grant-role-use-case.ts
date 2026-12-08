import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  grantLedgerResource,
  type Action,
  type GrantLedgerResource,
} from "../../authz/authz-entity.js";
import type { RegistryStoreRepo } from "../../registry/registry-store-repo.js";
import {
  appDefinesRole,
  requireUserSubject,
  UnknownApp,
  UnknownRole,
  type Grant,
} from "../grant-entity.js";
import type { GrantsRepo } from "../grants-repo.js";

export interface GrantRoleInput extends Grant {
  caller: Principal;
}

export interface GrantRoleUseCase {
  execute(input: GrantRoleInput): Promise<void>;
}

export class GrantRoleUseCaseImpl implements GrantRoleUseCase {
  constructor(
    private readonly grants: GrantsRepo,
    private readonly registry: RegistryStoreRepo,
    private readonly assertCan: AssertCanUseCase<Action, GrantLedgerResource>,
  ) {}

  async execute({ caller, ...grant }: GrantRoleInput): Promise<void> {
    await this.assertCan.execute({
      principal: caller,
      action: "grants:write",
      resource: grantLedgerResource(),
    });
    requireUserSubject(grant.subject);
    const apps = await this.registry.listApps();
    const app = apps.find(
      ({ identity, enabled }) => identity === grant.app && enabled,
    );
    if (app === undefined) {
      throw new UnknownApp(grant.app);
    }
    if (!appDefinesRole(app, grant.role)) {
      throw new UnknownRole(grant.app, grant.role);
    }
    await this.grants.add(grant);
  }
}
