import { FakePrincipalRolesRepo } from "./fake-principal-roles-repo.js";
import { describePrincipalRolesRepoContract } from "./principal-roles-repo-contract.js";

describePrincipalRolesRepoContract("FakePrincipalRolesRepo", (world) =>
  Promise.resolve(new FakePrincipalRolesRepo(world)),
);
