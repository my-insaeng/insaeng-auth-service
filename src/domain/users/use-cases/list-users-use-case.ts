import type { AssertCanUseCase, Principal } from "@insaeng/auth/domain";
import {
  userDirectoryResource,
  type Action,
  type UserDirectoryResource,
} from "../../authz/authz-entity.js";
import type { User } from "../user-entity.js";
import type { UsersRepo } from "../users-repo.js";

export interface ListUsersInput {
  caller: Principal;
}

export interface ListUsersUseCase {
  execute(input: ListUsersInput): Promise<User[]>;
}

export class ListUsersUseCaseImpl implements ListUsersUseCase {
  constructor(
    private readonly repo: UsersRepo,
    private readonly assertCan: AssertCanUseCase<Action, UserDirectoryResource>,
  ) {}

  async execute({ caller }: ListUsersInput): Promise<User[]> {
    await this.assertCan.execute({
      principal: caller,
      action: "users:list",
      resource: userDirectoryResource(),
    });
    const users = await this.repo.list();
    return users.filter((user) => !user.system);
  }
}
