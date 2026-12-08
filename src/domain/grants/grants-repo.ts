import type { Grant, GrantSubject } from "./grant-entity.js";

export interface GrantsRepo {
  listBySubject(subject: GrantSubject): Promise<Grant[]>;
  listByApp(app: string): Promise<Grant[]>;
  listAll(): Promise<Grant[]>;
  add(grant: Grant): Promise<void>;
  remove(grant: Grant): Promise<void>;
}
