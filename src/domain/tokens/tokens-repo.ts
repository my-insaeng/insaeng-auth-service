import type { Jwks } from "./token-entity.js";

export interface TokensRepo {
  findJwks(): Promise<Jwks>;
  issueForCookieHeader(cookieHeader: string): Promise<string | undefined>;
}
