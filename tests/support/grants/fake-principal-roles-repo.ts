import {
  appDefinesRole,
  type Grant,
  type GrantSubject,
  type PrincipalRoles,
} from "../../../src/domain/grants/grant-entity.js";
import type {
  PrincipalRolesQuery,
  PrincipalRolesRepo,
} from "../../../src/domain/grants/principal-roles-repo.js";
import type {
  App,
  Client,
} from "../../../src/domain/registry/registry-entity.js";
import { isBanActive } from "../../../src/domain/sessions/session-entity.js";

interface SubjectGrant {
  readonly subject: GrantSubject;
  readonly app: string;
  readonly role: string;
}

function userSubjectGrant({ userId, app, role }: Grant): SubjectGrant {
  return { subject: { kind: "user", id: userId }, app, role };
}

function grantsOfClient(client: Client): SubjectGrant[] {
  return client.grants.flatMap(({ app, roles }) =>
    roles.map((role) => ({
      subject: { kind: "client", id: client.id },
      app,
      role,
    })),
  );
}

export interface PrincipalRolesUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly banned: boolean;
  readonly banExpires: Date | null;
}

export interface PrincipalRolesWorld {
  readonly users?: readonly PrincipalRolesUser[];
  readonly apps?: readonly App[];
  readonly clients?: readonly Client[];
  readonly grants?: readonly Grant[];
}

export function aPrincipalRolesUser(
  overrides: Partial<PrincipalRolesUser> = {},
): PrincipalRolesUser {
  return {
    id: "alice",
    email: "alice@example.com",
    name: "Alice",
    banned: false,
    banExpires: null,
    ...overrides,
  };
}

export class FakePrincipalRolesRepo implements PrincipalRolesRepo {
  constructor(private readonly world: PrincipalRolesWorld = {}) {}

  rolesFor({
    subject,
    app,
  }: PrincipalRolesQuery): Promise<PrincipalRoles | undefined> {
    if (subject.kind === "client") {
      return Promise.resolve({ roles: this.definedRoles(subject, app) });
    }
    const user = this.world.users?.find(({ id }) => id === subject.id);
    if (user === undefined || isBanActive(user, new Date())) {
      return Promise.resolve(undefined);
    }
    const { email, name } = user;
    return Promise.resolve({
      roles: this.definedRoles(subject, app),
      email,
      name,
    });
  }

  private definedRoles(subject: GrantSubject, identity: string): string[] {
    const app = this.world.apps?.find(
      (candidate) => candidate.identity === identity && candidate.enabled,
    );
    if (app === undefined) {
      return [];
    }
    const roles = this.grantsOf(subject)
      .filter(
        (grant) => grant.app === identity && appDefinesRole(app, grant.role),
      )
      .map((grant) => grant.role);
    return [...new Set(roles)].sort();
  }

  private grantsOf(subject: GrantSubject): SubjectGrant[] {
    if (subject.kind === "user") {
      return (this.world.grants ?? [])
        .filter((grant) => grant.userId === subject.id)
        .map(userSubjectGrant);
    }
    return (this.world.clients ?? [])
      .filter((client) => client.id === subject.id && client.enabled)
      .flatMap(grantsOfClient);
  }
}
