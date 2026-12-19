import { spawn } from "node:child_process";
import { parseVersion, type Semver } from "./semver.ts";
import type { RawCommit } from "./types.ts";

export class GitError extends Error {
  readonly args: string[];
  readonly exitCode: number | null;
  readonly stderr: string;

  constructor(message: string, args: string[], exitCode: number | null, stderr: string) {
    super(message);
    this.name = "GitError";
    this.args = args;
    this.exitCode = exitCode;
    this.stderr = stderr;
  }
}

export function runGit(args: readonly string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const fail = (error: GitError): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error: Error) => {
      fail(new GitError(`could not run git: ${error.message}`, [...args], null, ""));
    });
    child.on("close", (code: number | null) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolve(stdout);
        return;
      }
      const detail = stderr.trim();
      reject(
        new GitError(
          `git ${args.join(" ")} failed with exit code ${code ?? "unknown"}${detail ? `: ${detail}` : ""}`,
          [...args],
          code,
          stderr,
        ),
      );
    });
  });
}

export async function getGitVersion(cwd: string): Promise<string> {
  return (await runGit(["--version"], cwd)).trim();
}

export async function isGitRepo(cwd: string): Promise<boolean> {
  try {
    const output = await runGit(["rev-parse", "--is-inside-work-tree"], cwd);
    return output.trim() === "true";
  } catch {
    return false;
  }
}

export async function getRemoteUrl(cwd: string): Promise<string | null> {
  try {
    const output = await runGit(["remote", "get-url", "origin"], cwd);
    const trimmed = output.trim();
    return trimmed === "" ? null : trimmed;
  } catch {
    return null;
  }
}

export async function hasCommits(cwd: string): Promise<boolean> {
  try {
    await runGit(["rev-parse", "--verify", "--quiet", "HEAD"], cwd);
    return true;
  } catch {
    return false;
  }
}

/**
 * Build the revision range passed to `git log`.
 * No from ref means "everything reachable from to" (git log's default).
 */
export function buildRange(from: string | null | undefined, to: string): string | null {
  const target = to.trim() === "" ? "HEAD" : to.trim();
  const base = from?.trim();
  if (!base) return target === "HEAD" ? null : target;
  return `${base}..${target}`;
}

const LOG_FORMAT = "--format=%H%x00%h%x00%s%x00%b%x1e";

export function parseLog(output: string): RawCommit[] {
  const commits: RawCommit[] = [];
  for (const record of output.split("\x1e")) {
    const cleaned = record.replace(/^\r?\n+/, "");
    if (cleaned.trim() === "") continue;
    const fields = cleaned.split("\x00");
    const hash = fields[0] ?? "";
    const shortHash = fields[1] ?? "";
    const subject = fields[2] ?? "";
    const body = (fields[3] ?? "").replace(/\r\n/g, "\n").trimEnd();
    if (hash === "" || shortHash === "") continue;
    commits.push({ hash, shortHash, subject, body });
  }
  return commits;
}

export async function getCommits(cwd: string, range: string | null): Promise<RawCommit[]> {
  if (!(await hasCommits(cwd))) return [];
  const args = ["log", "--no-merges", LOG_FORMAT];
  if (range !== null) args.push(range);
  args.push("--");
  return parseLog(await runGit(args, cwd));
}

export interface VersionTag {
  tag: string;
  version: Semver;
}

/**
 * Semantic-version tags reachable from `to`, newest first.
 * Non-semver tags (release-notes, nightly, ...) are ignored.
 */
export async function listVersionTags(cwd: string, to: string): Promise<VersionTag[]> {
  let output: string;
  try {
    output = await runGit(["tag", "--merged", to, "--sort=-v:refname"], cwd);
  } catch {
    return [];
  }

  const tags: VersionTag[] = [];
  for (const line of output.split("\n")) {
    const tag = line.trim();
    if (tag === "") continue;
    const version = parseVersion(tag);
    if (version !== null) tags.push({ tag, version });
  }
  return tags;
}

export async function latestVersionTag(cwd: string, to: string): Promise<VersionTag | null> {
  const tags = await listVersionTags(cwd, to);
  return tags[0] ?? null;
}
