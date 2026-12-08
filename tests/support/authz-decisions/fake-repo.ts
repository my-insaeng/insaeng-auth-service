import type { Principal } from "@insaeng/auth/domain";
import type {
  BearerVerifyInput,
  BearerVerifyRepo,
} from "../../../src/domain/authz-decisions/bearer-verify-repo.js";

export class FakeBearerVerifyRepo implements BearerVerifyRepo {
  readonly principalsByTokenAndAudience = new Map<string, Principal>();
  readonly verified: BearerVerifyInput[] = [];

  accept(token: string, audience: string, principal: Principal): this {
    this.principalsByTokenAndAudience.set(`${audience} ${token}`, principal);
    return this;
  }

  verify(input: BearerVerifyInput): Promise<Principal | undefined> {
    this.verified.push(input);
    return Promise.resolve(
      this.principalsByTokenAndAudience.get(`${input.audience} ${input.token}`),
    );
  }
}
