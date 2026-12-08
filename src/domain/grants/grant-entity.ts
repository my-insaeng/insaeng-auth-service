import type { App, Client } from "../registry/registry-entity.js";

export type GrantSubjectKind = "user" | "client";

export interface GrantSubject {
  readonly kind: GrantSubjectKind;
  readonly id: string;
}

export interface Grant {
  readonly subject: GrantSubject;
  readonly app: string;
  readonly role: string;
}

export interface PrincipalRoles {
  readonly roles: readonly string[];
  readonly email?: string;
  readonly name?: string;
}

export function sameSubject(left: GrantSubject, right: GrantSubject): boolean {
  return left.kind === right.kind && left.id === right.id;
}

export function sameGrant(left: Grant, right: Grant): boolean {
  return (
    sameSubject(left.subject, right.subject) &&
    left.app === right.app &&
    left.role === right.role
  );
}

export function grantsOfClient(client: Client): Grant[] {
  return client.grants.flatMap(({ app, roles }) =>
    roles.map((role) => ({
      subject: { kind: "client", id: client.id },
      app,
      role,
    })),
  );
}

export function appDefinesRole(app: App, role: string): boolean {
  return app.roles.some(({ name }) => name === role);
}

export class UnknownApp extends Error {
  override readonly name = "UnknownApp";

  constructor(readonly app: string) {
    super(`App ${app} is not registered or is disabled`);
  }
}

export class UnknownRole extends Error {
  override readonly name = "UnknownRole";

  constructor(
    readonly app: string,
    readonly role: string,
  ) {
    super(`App ${app} does not define role ${role}`);
  }
}

export class UnknownUser extends Error {
  override readonly name = "UnknownUser";

  constructor(readonly userId: string) {
    super(`User ${userId} does not exist`);
  }
}

export class ClientGrantsAreDeclared extends Error {
  override readonly name = "ClientGrantsAreDeclared";

  constructor(readonly clientId: string) {
    super(`Client ${clientId} grants are declared on its Client resource`);
  }
}

export function requireUserSubject(subject: GrantSubject): void {
  if (subject.kind !== "user") {
    throw new ClientGrantsAreDeclared(subject.id);
  }
}
