import type { Principal } from "@insaeng/auth/domain";

export interface BearerVerifyInput {
  readonly token: string;
  readonly audience: string;
}

export interface BearerVerifyRepo {
  verify(input: BearerVerifyInput): Promise<Principal | undefined>;
}
