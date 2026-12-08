import type { Principal } from "@insaeng/auth/domain";
import { appIdentity } from "../../registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../registry/registry-store-repo.js";
import type { BearerVerifyRepo } from "../bearer-verify-repo.js";
import {
  bearerToken,
  isPresentHeader,
  type GateCredential,
  type AuthzDecision,
  type AuthzDenialReason,
} from "../authz-decision-entity.js";

export interface DecideGateAccessInput {
  readonly host: string | undefined;
  readonly authorizationHeader: string | undefined;
  readonly cookieHeader: string | undefined;
}

export interface DecideGateAccessUseCase {
  execute(input: DecideGateAccessInput): Promise<AuthzDecision>;
}

export class DecideGateAccessUseCaseImpl implements DecideGateAccessUseCase {
  constructor(
    private readonly registry: RegistryStoreRepo,
    private readonly bearers: BearerVerifyRepo,
  ) {}

  async execute({
    host,
    authorizationHeader,
  }: DecideGateAccessInput): Promise<AuthzDecision> {
    const app = await this.enabledAppIdentity(host);
    if (app === undefined) {
      return deny("unknown_app");
    }
    if (isPresentHeader(authorizationHeader)) {
      return this.decideBearer(app, authorizationHeader);
    }
    return deny("no_credentials");
  }

  private async enabledAppIdentity(
    host: string | undefined,
  ): Promise<string | undefined> {
    if (!isPresentHeader(host)) {
      return undefined;
    }
    const identity = appIdentity(host);
    const apps = await this.registry.listApps();
    return apps.some((app) => app.identity === identity && app.enabled)
      ? identity
      : undefined;
  }

  private async decideBearer(
    app: string,
    authorizationHeader: string,
  ): Promise<AuthzDecision> {
    const token = bearerToken(authorizationHeader);
    const principal =
      token === undefined
        ? undefined
        : await this.bearers.verify({ token, audience: app });
    return principal === undefined
      ? deny("invalid_bearer")
      : allow(app, "bearer", principal);
  }
}

function allow(
  app: string,
  credential: GateCredential,
  principal: Principal,
): AuthzDecision {
  return { outcome: "allow", app, credential, principal };
}

function deny(reason: AuthzDenialReason): AuthzDecision {
  return { outcome: "deny", reason };
}
