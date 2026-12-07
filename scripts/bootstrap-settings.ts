import { execFile } from "node:child_process";

export type GhRunner = (
  args: readonly string[],
  stdin?: string,
) => Promise<string>;

export interface Ruleset {
  name: string;
  [field: string]: unknown;
}

interface RepoView {
  nameWithOwner: string;
  viewerPermission: string;
}

interface ExistingRuleset {
  id: number;
  name: string;
}

const repoSettings = {
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  delete_branch_on_merge: true,
  security_and_analysis: {
    secret_scanning: { status: "enabled" },
    secret_scanning_push_protection: { status: "enabled" },
    dependabot_security_updates: { status: "enabled" },
  },
};

const workflowPermissions = {
  default_workflow_permissions: "read",
  can_approve_pull_request_reviews: false,
};

const dependabotAlerts = "vulnerability-alerts";

const securityFeatures = [
  "automated-security-fixes",
  "private-vulnerability-reporting",
] as const;

export const runGh: GhRunner = (args, stdin) =>
  new Promise((resolve, reject) => {
    const child = execFile("gh", args, (error, stdout, stderr) => {
      if (error) {
        const detail = stderr.trim() || error.message;
        reject(new Error(`gh ${args.join(" ")} failed: ${detail}`));
        return;
      }
      resolve(stdout);
    });
    child.stdin?.end(stdin ?? "");
  });

async function api(
  gh: GhRunner,
  method: "GET" | "PATCH" | "POST" | "PUT",
  endpoint: string,
  body?: object,
): Promise<string> {
  const args = ["api", "--method", method, endpoint];
  if (body === undefined) {
    return gh(args);
  }
  return gh([...args, "--input", "-"], JSON.stringify(body));
}

export function parseRuleset(content: string): Ruleset {
  const ruleset = JSON.parse(content) as Record<string, unknown>;
  const { name } = ruleset;
  if (typeof name !== "string" || name === "") {
    throw new Error("The ruleset needs a name");
  }
  return { ...ruleset, name };
}

export async function requireAdminRepo(gh: GhRunner): Promise<string> {
  try {
    await gh(["auth", "status"]);
  } catch {
    throw new Error(
      "gh is not installed or not logged in. Run `gh auth login` as an admin of this repository, then rerun pnpm bootstrap.",
    );
  }
  const repo = JSON.parse(
    await gh(["repo", "view", "--json", "nameWithOwner,viewerPermission"]),
  ) as RepoView;
  if (repo.viewerPermission !== "ADMIN") {
    throw new Error(
      `Applying settings to ${repo.nameWithOwner} needs admin, but gh has ${repo.viewerPermission}. Log in to gh as an admin, then rerun pnpm bootstrap.`,
    );
  }
  return repo.nameWithOwner;
}

async function upsertRuleset(
  gh: GhRunner,
  repo: string,
  ruleset: Ruleset,
): Promise<string> {
  const existing = JSON.parse(
    await api(
      gh,
      "GET",
      `repos/${repo}/rulesets?includes_parents=false&per_page=100`,
    ),
  ) as ExistingRuleset[];
  const match = existing.find(({ name }) => name === ruleset.name);
  if (match === undefined) {
    await api(gh, "POST", `repos/${repo}/rulesets`, ruleset);
    return `${repo}: created the ${ruleset.name} ruleset`;
  }
  await api(gh, "PUT", `repos/${repo}/rulesets/${String(match.id)}`, ruleset);
  return `${repo}: updated the ${ruleset.name} ruleset`;
}

export async function applyRepoSettings(
  gh: GhRunner,
  repo: string,
  ruleset: Ruleset,
): Promise<string[]> {
  await api(gh, "PUT", `repos/${repo}/${dependabotAlerts}`);
  await api(gh, "PATCH", `repos/${repo}`, repoSettings);
  for (const feature of securityFeatures) {
    await api(gh, "PUT", `repos/${repo}/${feature}`);
  }
  await api(
    gh,
    "PUT",
    `repos/${repo}/actions/permissions/workflow`,
    workflowPermissions,
  );
  return [
    `${repo}: squash-only merges and delete branch on merge`,
    `${repo}: secret scanning with push protection, Dependabot alerts and security updates, private vulnerability reporting`,
    `${repo}: read-only Actions token that cannot approve pull requests`,
    await upsertRuleset(gh, repo, ruleset),
  ];
}
