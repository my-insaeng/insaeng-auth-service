import type { SignOutResult } from "../sign-in-entity.js";
import type { SignInRepo } from "../sign-in-repo.js";

export interface SignOutInput {
  cookie: string | undefined;
}

export interface SignOutUseCase {
  execute(input: SignOutInput): Promise<SignOutResult>;
}

export class SignOutUseCaseImpl implements SignOutUseCase {
  constructor(private readonly repo: SignInRepo) {}

  execute({ cookie }: SignOutInput): Promise<SignOutResult> {
    return this.repo.signOut(cookie);
  }
}
