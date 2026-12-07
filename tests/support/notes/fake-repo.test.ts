import { FakeNotesRepo } from "./fake-repo.js";
import { describeNotesRepoContract } from "./notes-repo-contract.js";

describeNotesRepoContract("FakeNotesRepo", () =>
  Promise.resolve(new FakeNotesRepo()),
);
