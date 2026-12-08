import { FakeGrantsRepo } from "./fake-repo.js";
import { describeGrantsRepoContract } from "./grants-repo-contract.js";

describeGrantsRepoContract("FakeGrantsRepo", () =>
  Promise.resolve(new FakeGrantsRepo()),
);
