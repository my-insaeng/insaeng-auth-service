import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  deviceResource,
  entityUid,
  type Action,
  type DeviceResource,
} from "../../authz/authz-entity.js";
import { NotFound } from "../device-entity.js";
import type { DevicesRepo } from "../devices-repo.js";

export interface RevokeDeviceInput {
  id: string;
  caller: Principal;
}

export interface RevokeDeviceUseCase {
  execute(input: RevokeDeviceInput): Promise<void>;
}

export class RevokeDeviceUseCaseImpl implements RevokeDeviceUseCase {
  constructor(
    private readonly repo: DevicesRepo,
    private readonly assertCan: AssertCanUseCase<Action, DeviceResource>,
  ) {}

  async execute({ id, caller }: RevokeDeviceInput): Promise<void> {
    const device = await this.repo.findById(id);
    if (device === undefined) {
      throw new NotFound(id);
    }
    await this.assertCan.execute({
      principal: caller,
      action: "devices:revoke",
      resource: deviceResource(
        { owner: entityUid("User", device.userId) },
        device.id,
      ),
    });
    await this.repo.revoke(id);
  }
}
