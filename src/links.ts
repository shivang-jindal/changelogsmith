/**
 * Turn a git remote URL into a browsable repository URL.
 * Only github.com is supported; anything else returns null so callers
 * fall back to plain commit hashes instead of guessing a URL scheme.
 */
export function normalizeRemoteUrl(remote: string | null | undefined): string | null {
  if (!remote) return null;
  const value = remote.trim();
  if (value === "") return null;

  let host: string;
  let path: string;

  if (value.includes("://")) {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return null;
    }
    host = parsed.hostname;
    path = parsed.pathname;
  } else {
    // scp-like syntax: git@github.com:owner/repo.git
    const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(.+)$/.exec(value);
    if (!scp) return null;
    host = scp[1] ?? "";
    path = scp[2] ?? "";
  }

  if (host.toLowerCase() !== "github.com") return null;

  const cleaned = path.replace(/^\/+/, "").replace(/\/+$/, "").replace(/\.git$/, "");
  const segments = cleaned.split("/").filter((segment) => segment !== "");
  if (segments.length < 2) return null;

  return `https://github.com/${segments[0]}/${segments[1]}`;
}

export function commitUrl(repository: string, hash: string): string {
  return `${repository}/commit/${hash}`;
}

export function compareUrl(repository: string, from: string, to: string): string {
  return `${repository}/compare/${from}...${to}`;
}
