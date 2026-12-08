import {
  sameGrant,
  sameSubject,
  type Grant,
  type GrantSubject,
} from "../../../src/domain/grants/grant-entity.js";
import type { GrantsRepo } from "../../../src/domain/grants/grants-repo.js";

export function aUserGrant(overrides: Partial<Grant> = {}): Grant {
  return {
    subject: { kind: "user", id: "alice" },
    app: "https://notes.apps.jaewonyang.com",
    role: "reader",
    ...overrides,
  };
}

export class FakeGrantsRepo implements GrantsRepo {
  grants: Grant[];

  constructor(...seed: Grant[]) {
    this.grants = [...seed];
  }

  listBySubject(subject: GrantSubject): Promise<Grant[]> {
    return Promise.resolve(
      this.grants.filter((grant) => sameSubject(grant.subject, subject)),
    );
  }

  listByApp(app: string): Promise<Grant[]> {
    return Promise.resolve(this.grants.filter((grant) => grant.app === app));
  }

  listAll(): Promise<Grant[]> {
    return Promise.resolve([...this.grants]);
  }

  add(grant: Grant): Promise<void> {
    if (!this.grants.some((stored) => sameGrant(stored, grant))) {
      this.grants.push(grant);
    }
    return Promise.resolve();
  }

  remove(grant: Grant): Promise<void> {
    this.grants = this.grants.filter((stored) => !sameGrant(stored, grant));
    return Promise.resolve();
  }
}
