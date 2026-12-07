export type Action = never;

export interface EntityUid<Type extends string> {
  type: Type;
  id: string;
}

export type Client = Record<string, never>;

export type Role = Record<string, never>;

export type User = Record<string, never>;
