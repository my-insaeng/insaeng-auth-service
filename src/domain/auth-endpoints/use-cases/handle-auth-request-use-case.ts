import type { AuthEndpointsRepo } from "../auth-endpoints-repo.js";

const adminPrefix = "/api/auth/admin";

function decodeFully(path: string): string {
  let decoded = path;
  for (;;) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return decoded;
    }
    if (next === decoded) {
      return decoded;
    }
    decoded = next;
  }
}

function isAdminPath(rawPath: string): boolean {
  const path = decodeFully(rawPath).replaceAll(/\/+/g, "/").toLowerCase();
  return path === adminPrefix || path.startsWith(`${adminPrefix}/`);
}

export interface HandleAuthRequestUseCase {
  execute(request: Request): Promise<Response | undefined>;
}

export class HandleAuthRequestUseCaseImpl implements HandleAuthRequestUseCase {
  constructor(private readonly repo: AuthEndpointsRepo) {}

  async execute(request: Request): Promise<Response | undefined> {
    if (isAdminPath(new URL(request.url).pathname)) {
      return undefined;
    }
    return this.repo.handle(request);
  }
}
