import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  deviceResource,
  entityUid,
  type Action,
  type DeviceResource,
} from "../../authz/authz-entity.js";
import type { Device } from "../device-entity.js";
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
      resource: deviceResource({ owner: entityUid("User", caller.id) }),
    });
    return this.repo.listByUser(caller.id);
  }
}
