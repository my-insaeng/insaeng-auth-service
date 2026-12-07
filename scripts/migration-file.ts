const migrationTimeouts = {
  lock_timeout: "5s",
  statement_timeout: "30s",
} as const;

export function migrationFileContent(plan: string): string {
  const timeouts = Object.entries(migrationTimeouts)
    .map(([setting, value]) => `SET LOCAL ${setting} = '${value}';`)
    .join("\n");
  return `${timeouts}\n\n${plan}\n`;
}
