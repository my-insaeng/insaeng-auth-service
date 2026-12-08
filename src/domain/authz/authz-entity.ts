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

export function entityUid<Type extends string>(
  type: Type,
  id: string,
): EntityUid<Type> {
  return { type, id };
}

export type AppRegistry = Record<string, never>;

export type AppRegistryResource = Pick<EntityUid<"AppRegistry">, "type"> & {
  id?: string;
};

export function appRegistryResource(id?: string): AppRegistryResource {
  return {
    type: "AppRegistry",
    ...(id === undefined ? {} : { id }),
  };
}

export type Client = Record<string, never>;

export type ClientResource = Pick<EntityUid<"Client">, "type"> & {
  id?: string;
};

export function clientResource(id?: string): ClientResource {
  return {
    type: "Client",
    ...(id === undefined ? {} : { id }),
  };
}

export interface Device {
  owner: EntityUid<"User">;
}

export type DeviceResource = {
  type: "Device";
  id?: string;
} & Pick<Device, keyof Device>;

export function deviceResource(
  attributes: Device,
  id?: string,
): DeviceResource {
  return {
    type: "Device",
    ...(id === undefined ? {} : { id }),
    ...attributes,
  };
}

export type GrantLedger = Record<string, never>;

export type GrantLedgerResource = Pick<EntityUid<"GrantLedger">, "type"> & {
  id?: string;
};

export function grantLedgerResource(id?: string): GrantLedgerResource {
  return {
    type: "GrantLedger",
    ...(id === undefined ? {} : { id }),
  };
}

export type Role = Record<string, never>;

export type RoleResource = Pick<EntityUid<"Role">, "type"> & {
  id?: string;
};

export function roleResource(id?: string): RoleResource {
  return {
    type: "Role",
    ...(id === undefined ? {} : { id }),
  };
}

export type User = Record<string, never>;

export type UserResource = Pick<EntityUid<"User">, "type"> & {
  id?: string;
};

export function userResource(id?: string): UserResource {
  return {
    type: "User",
    ...(id === undefined ? {} : { id }),
  };
}

export type UserDirectory = Record<string, never>;

export type UserDirectoryResource = Pick<EntityUid<"UserDirectory">, "type"> & {
  id?: string;
};

export function userDirectoryResource(id?: string): UserDirectoryResource {
  return {
    type: "UserDirectory",
    ...(id === undefined ? {} : { id }),
  };
}
