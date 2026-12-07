import { planSchemaChange } from "./schema-plan.js";

const plan = await planSchemaChange();

if (plan === "") {
  console.log("schema/ and migrations/ match.");
} else {
  console.error(
    "schema/ and migrations/ differ. Run `pnpm db:diff --name <change>` to write a migration for:\n",
  );
  console.log(plan);
  process.exitCode = 1;
}
