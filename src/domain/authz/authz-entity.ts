export type Action =
  | "devices:read"
  | "devices:revoke"
  | "grants:read"
  | "grants:write"
  | "registry:read"
  | "users:ban"
  | "users:list";

export interface EntityUid<Type extends string> {
  type: Type;
  id: string;
}

export type AppRegistry = Record<string, never>;

export type Client = Record<string, never>;

export interface Device {
  owner: EntityUid<"User">;
}

export type GrantLedger = Record<string, never>;

export type Role = Record<string, never>;

export type User = Record<string, never>;

export type UserDirectory = Record<string, never>;
