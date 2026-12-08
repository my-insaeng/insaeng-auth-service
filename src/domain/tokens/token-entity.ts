export interface AccessTokenClaims {
  readonly sub: string;
  readonly aud: string;
  readonly roles: readonly string[];
  readonly email?: string;
  readonly name?: string;
  readonly client_id?: string;
}
