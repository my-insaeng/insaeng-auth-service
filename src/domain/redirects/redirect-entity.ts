export interface RedirectRule {
  parentDomain: string;
  fallback: string;
}

export function safeRedirect(
  target: string | undefined,
  { parentDomain, fallback }: RedirectRule,
): string {
  if (target === undefined) {
    return fallback;
  }
  const url = URL.parse(target);
  if (url === null || !isAllowedRedirect(url, parentDomain)) {
    return fallback;
  }
  return url.href;
}

function isAllowedRedirect(url: URL, parentDomain: string): boolean {
  return (
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    isStrictSubdomain(url.hostname, parentDomain.toLowerCase())
  );
}

function isStrictSubdomain(hostname: string, parentDomain: string): boolean {
  const suffix = `.${parentDomain}`;
  if (!hostname.endsWith(suffix)) {
    return false;
  }
  const subdomain = hostname.slice(0, -suffix.length);
  return subdomain.split(".").every((label) => label.length > 0);
}
