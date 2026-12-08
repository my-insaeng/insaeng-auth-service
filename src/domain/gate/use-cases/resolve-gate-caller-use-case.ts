import type { Principal } from "@insaeng/auth/domain";
import { appIdentity } from "../../registry/registry-entity.js";
import type { RegistryStoreRepo } from "../../registry/registry-store-repo.js";
import type { BearerVerifyRepo } from "../bearer-verify-repo.js";
import {
  bearerToken,
  isPresentHeader,
  type GateCaller,
  type GateCredential,
  type GateRejection,
} from "../gate-entity.js";

export interface ResolveGateCallerInput {
  readonly host: string | undefined;
  readonly authorizationHeader: string | undefined;
  readonly cookieHeader: string | undefined;
}

export interface ResolveGateCallerUseCase {
  execute(input: ResolveGateCallerInput): Promise<GateCaller>;
}

export class ResolveGateCallerUseCaseImpl implements ResolveGateCallerUseCase {
  constructor(
    private readonly registry: RegistryStoreRepo,
    private readonly bearers: BearerVerifyRepo,
  ) {}

  async execute({
    host,
    authorizationHeader,
  }: ResolveGateCallerInput): Promise<GateCaller> {
    const app = await this.enabledAppIdentity(host);
    if (app === undefined) {
      return rejected("unknown_app");
    }
    if (isPresentHeader(authorizationHeader)) {
      return this.resolveBearer(app, authorizationHeader);
    }
    return rejected("no_credentials");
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

  private async resolveBearer(
    app: string,
    authorizationHeader: string,
  ): Promise<GateCaller> {
    const token = bearerToken(authorizationHeader);
    const principal =
      token === undefined
        ? undefined
        : await this.bearers.verify({ token, audience: app });
    return principal === undefined
      ? rejected("invalid_bearer")
      : allowed(app, "bearer", principal);
  }
}

function allowed(
  app: string,
  credential: GateCredential,
  principal: Principal,
): GateCaller {
  return { outcome: "allowed", app, credential, principal };
}

function rejected(reason: GateRejection): GateCaller {
  return { outcome: "rejected", reason };
}
