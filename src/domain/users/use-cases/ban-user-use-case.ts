import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  userDirectoryResource,
  type Action,
  type UserDirectoryResource,
} from "../../authz/authz-entity.js";
import { CannotBanSelf, NotFound } from "../user-entity.js";
import type { UsersRepo } from "../users-repo.js";

export interface BanUserInput {
  id: string;
  banned: boolean;
  caller: Principal;
}

export interface BanUserUseCase {
  execute(input: BanUserInput): Promise<void>;
}

export class BanUserUseCaseImpl implements BanUserUseCase {
  constructor(
    private readonly repo: UsersRepo,
    private readonly assertCan: AssertCanUseCase<Action, UserDirectoryResource>,
  ) {}

  async execute({ id, banned, caller }: BanUserInput): Promise<void> {
    await this.assertCan.execute({
      principal: caller,
      action: "users:ban",
      resource: userDirectoryResource(),
    });
    if (banned && id === caller.id) {
      throw new CannotBanSelf(id);
    }
    const user = await this.repo.findById(id);
    if (user === undefined || user.system) {
      throw new NotFound(id);
    }
    await this.repo.setBanned(id, banned);
  }
}
