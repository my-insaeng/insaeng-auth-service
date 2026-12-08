export interface AccessTokenClaims {
  readonly sub: string;
  readonly aud: string;
  readonly roles: readonly string[];
  readonly email?: string;
  readonly name?: string;
  readonly client_id?: string;
}

export interface PublicJwk {
  readonly kid: string;
  readonly kty: string;
  readonly alg: string;
  readonly crv?: string;
  readonly x?: string;
}

export interface Jwks {
  readonly keys: readonly PublicJwk[];
}

export interface IssuedAccessToken {
  readonly token: string;
  readonly setCookies: readonly string[];
}
