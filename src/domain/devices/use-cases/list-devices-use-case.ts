import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import type { Action } from "../../authz/authz-entity.js";
import {
  deviceResource,
  type Device,
  type DeviceResource,
} from "../device-entity.js";
import type { DevicesRepo } from "../devices-repo.js";

export interface ListDevicesInput {
  caller: Principal;
}

export interface ListDevicesUseCase {
  execute(input: ListDevicesInput): Promise<Device[]>;
}

export class ListDevicesUseCaseImpl implements ListDevicesUseCase {
  constructor(
    private readonly repo: DevicesRepo,
    private readonly assertCan: AssertCanUseCase<Action, DeviceResource>,
  ) {}

  async execute({ caller }: ListDevicesInput): Promise<Device[]> {
    await this.assertCan.execute({
      principal: caller,
      action: "devices:read",
      resource: deviceResource(caller.id),
    });
    return this.repo.listByUser(caller.id);
  }
}
