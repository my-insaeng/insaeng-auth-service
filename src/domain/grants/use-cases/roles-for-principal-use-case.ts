import type { RegistryStoreRepo } from "../../registry/registry-store-repo.js";
import {
  appDefinesRole,
  grantsOfClient,
  type Grant,
  type GrantSubject,
} from "../grant-entity.js";
import type { GrantsRepo } from "../grants-repo.js";

export interface RolesForPrincipalInput {
  subject: GrantSubject;
  app: string;
}

export interface RolesForPrincipalOutput {
  roles: string[];
}

export interface RolesForPrincipalUseCase {
  execute(input: RolesForPrincipalInput): Promise<RolesForPrincipalOutput>;
}

export class RolesForPrincipalUseCaseImpl implements RolesForPrincipalUseCase {
  constructor(
    private readonly grants: GrantsRepo,
    private readonly registry: RegistryStoreRepo,
  ) {}

  async execute({
    subject,
    app,
  }: RolesForPrincipalInput): Promise<RolesForPrincipalOutput> {
    const storedApp = (await this.registry.listApps()).find(
      (candidate) => candidate.identity === app && candidate.enabled,
    );
    if (storedApp === undefined) {
      return { roles: [] };
    }
    const roles = (await this.grantsOf(subject))
      .filter(
        (grant) => grant.app === app && appDefinesRole(storedApp, grant.role),
      )
      .map((grant) => grant.role);
    return { roles: [...new Set(roles)] };
  }

  private async grantsOf(subject: GrantSubject): Promise<Grant[]> {
    if (subject.kind === "user") {
      return this.grants.listBySubject(subject);
    }
    const client = (await this.registry.listClients()).find(
      (candidate) => candidate.id === subject.id && candidate.enabled,
    );
    return client === undefined ? [] : grantsOfClient(client);
  }
}
