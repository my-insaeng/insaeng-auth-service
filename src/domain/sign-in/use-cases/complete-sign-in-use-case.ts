import type { SignInCallback, SignInRedirect } from "../sign-in-entity.js";
import type { SignInRepo } from "../sign-in-repo.js";

export interface CompleteSignInUseCase {
  execute(callback: SignInCallback): Promise<SignInRedirect>;
}

export class CompleteSignInUseCaseImpl implements CompleteSignInUseCase {
  constructor(private readonly repo: SignInRepo) {}

  execute(callback: SignInCallback): Promise<SignInRedirect> {
    return this.repo.complete(callback);
  }
}
