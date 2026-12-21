import {
  type RedirectRule,
  safeRedirect,
} from "../../redirects/redirect-entity.js";
import type { SignInProvider, SignInRedirect } from "../sign-in-entity.js";
import type { SignInRepo } from "../sign-in-repo.js";

export interface StartSignInInput {
  provider: SignInProvider;
  redirect: string | undefined;
  resumeQuery?: string | undefined;
}

export interface StartSignInUseCase {
  execute(input: StartSignInInput): Promise<SignInRedirect>;
}

export class StartSignInUseCaseImpl implements StartSignInUseCase {
  constructor(
    private readonly repo: SignInRepo,
    private readonly redirectRule: RedirectRule,
  ) {}

  execute({
    provider,
    redirect,
    resumeQuery,
  }: StartSignInInput): Promise<SignInRedirect> {
    const target = safeRedirect(redirect, this.redirectRule);
    return this.repo.start({
      provider,
      callbackUrl: target,
      errorCallbackUrl: target,
      resumeQuery,
    });
  }
}
