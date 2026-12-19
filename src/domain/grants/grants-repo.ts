import type { Grant } from "./grant-entity.js";

export interface GrantsRepo {
  listAll(): Promise<Grant[]>;
  add(grant: Grant): Promise<void>;
  remove(grant: Grant): Promise<void>;
}
