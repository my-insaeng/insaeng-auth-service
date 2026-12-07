export type Action =
  "notes:create" | "notes:delete" | "notes:list" | "notes:read";

export interface EntityUid<Type extends string> {
  type: Type;
  id: string;
}

export type Client = Record<string, never>;

export interface Note {
  owner: EntityUid<"User">;
}

export type Role = Record<string, never>;

export type User = Record<string, never>;
