export type ClientType = "public" | "service";

export type GrantType =
  | "authorization_code"
  | "refresh_token"
  | "urn:ietf:params:oauth:grant-type:device_code";

export interface AppRole {
  readonly name: string;
  readonly description: string;
}

export interface Jwk {
  readonly kty: string;
  readonly kid?: string;
  readonly [parameter: string]: unknown;
}

export interface ClientGrant {
  readonly app: string;
  readonly roles: readonly string[];
}

export interface DeclaredApp {
  readonly name: string;
  readonly host: string;
  readonly displayName: string;
  readonly roles: readonly AppRole[];
}

export interface DeclaredClient {
  readonly name: string;
  readonly type: ClientType;
  readonly redirectUris: readonly string[];
  readonly grantTypes: readonly GrantType[];
  readonly apps: readonly string[];
  readonly jwks: readonly Jwk[];
  readonly grants: readonly ClientGrant[];
}

export interface DeclaredRegistry {
  readonly apps: readonly DeclaredApp[];
  readonly clients: readonly DeclaredClient[];
}

export interface App {
  readonly identity: string;
  readonly name: string;
  readonly displayName: string;
  readonly roles: readonly AppRole[];
  readonly enabled: boolean;
}

export interface Client {
  readonly id: string;
  readonly type: ClientType;
  readonly redirectUris: readonly string[];
  readonly grantTypes: readonly GrantType[];
  readonly apps: readonly string[];
  readonly jwks: readonly Jwk[];
  readonly grants: readonly ClientGrant[];
  readonly enabled: boolean;
}

export type SyncStatus =
  | { readonly outcome: "ready"; readonly inertGrants: number }
  | {
      readonly outcome: "conflict";
      readonly reason: string;
      readonly message: string;
      readonly inertGrants: number;
    };

export interface RegistrySyncRun {
  readonly ranAt: Date;
  readonly apps: ReadonlyMap<string, SyncStatus>;
  readonly clients: ReadonlyMap<string, SyncStatus>;
}

export function appIdentity(host: string): string {
  const normalisedHost = host
    .trim()
    .toLowerCase()
    .replace(/[/.]+$/, "");
  return `https://${normalisedHost}`;
}

export type ClientChangeRefusal =
  "ClientTypeChange" | "RedirectUrisRequired" | "InvalidJwks";

export class ClientChangeRefused extends Error {
  override readonly name = "ClientChangeRefused";

  constructor(
    readonly clientId: string,
    readonly reason: ClientChangeRefusal,
    message: string,
  ) {
    super(message);
  }
}

export function refusedClientChange(
  stored: Pick<Client, "type" | "redirectUris">,
  changed: Client,
): ClientChangeRefused | null {
  if (stored.type !== changed.type) {
    return new ClientChangeRefused(
      changed.id,
      "ClientTypeChange",
      `Client ${changed.id} cannot change from ${stored.type} to ${changed.type} in place; declare it under a new name`,
    );
  }
  if (stored.redirectUris.length > 0 && changed.redirectUris.length === 0) {
    return new ClientChangeRefused(
      changed.id,
      "RedirectUrisRequired",
      `Client ${changed.id} cannot clear its redirect URIs once it has any; declare at least one`,
    );
  }
  return null;
}

export function declaredRegistryProblems({
  apps,
  clients,
}: DeclaredRegistry): string[] {
  const problems: string[] = [];
  const rolesByApp = new Map<string, Set<string>>();
  const identities = new Set<string>();
  for (const app of apps) {
    if (rolesByApp.has(app.name)) {
      problems.push(`Duplicate app name ${app.name}`);
    }
    rolesByApp.set(app.name, new Set(app.roles.map((role) => role.name)));
    const identity = appIdentity(app.host);
    if (identities.has(identity)) {
      problems.push(`Duplicate app host ${app.host}`);
    }
    identities.add(identity);
  }
  const clientNames = new Set<string>();
  for (const client of clients) {
    if (clientNames.has(client.name)) {
      problems.push(`Duplicate client name ${client.name}`);
    }
    clientNames.add(client.name);
    for (const app of client.apps) {
      if (!rolesByApp.has(app)) {
        problems.push(`Client ${client.name} names unknown app ${app}`);
      }
    }
    for (const grant of client.grants) {
      const declaredRoles = rolesByApp.get(grant.app);
      if (!declaredRoles) {
        problems.push(`Client ${client.name} grants unknown app ${grant.app}`);
        continue;
      }
      for (const role of grant.roles) {
        if (!declaredRoles.has(role)) {
          problems.push(
            `Client ${client.name} grants role ${role} that app ${grant.app} does not declare`,
          );
        }
      }
    }
  }
  return problems;
}

export class InvalidDeclaredRegistry extends Error {
  override readonly name = "InvalidDeclaredRegistry";

  constructor(readonly problems: readonly string[]) {
    super(
      `Declared registry is invalid:\n${problems.map((problem) => `- ${problem}`).join("\n")}`,
    );
  }
}
