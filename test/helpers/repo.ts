import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let cachedGit: boolean | null = null;

/** Whether `git` can be spawned at all. Integration tests skip honestly when not. */
export function hasGit(): Promise<boolean> {
  if (cachedGit !== null) return Promise.resolve(cachedGit);
  return new Promise((resolve) => {
    execFile("git", ["--version"], { windowsHide: true }, (error) => {
      cachedGit = error === null;
      resolve(cachedGit);
    });
  });
}

export interface TempRepo {
  dir: string;
  git(args: readonly string[], env?: Record<string, string>): Promise<string>;
  commit(message: string, options?: { files?: Record<string, string> }): Promise<string>;
  tag(name: string): Promise<void>;
  remote(url: string): Promise<void>;
  write(file: string, content: string): Promise<void>;
  cleanup(): Promise<void>;
}

/**
 * A throwaway git repository with deterministic commit dates, so log order
 * does not depend on how fast the test machine is.
 */
export async function createTempRepo(): Promise<TempRepo> {
  const dir = await mkdtemp(join(tmpdir(), "changelogsmith-"));
  let commitCount = 0;

  const git = (args: readonly string[], env: Record<string, string> = {}): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile(
        "git",
        [...args],
        { cwd: dir, windowsHide: true, env: { ...process.env, ...env } },
        (error, stdout, stderr) => {
          if (error) reject(new Error(`git ${args.join(" ")} failed: ${stderr.trim() || error.message}`));
          else resolve(stdout);
        },
      );
    });

  await git(["init", "-b", "main"]);
  await git(["config", "user.name", "Test User"]);
  await git(["config", "user.email", "test@example.com"]);
  await git(["config", "commit.gpgsign", "false"]);
  await git(["config", "core.autocrlf", "false"]);

  return {
    dir,
    git,
    async commit(message, options = {}) {
      commitCount += 1;
      const files = options.files ?? { [`file-${commitCount}.txt`]: `commit ${commitCount}\n` };
      for (const [name, content] of Object.entries(files)) {
        await writeFile(join(dir, name), content, "utf8");
      }
      await git(["add", "-A"]);
      const minutes = String(Math.floor(commitCount / 60)).padStart(2, "0");
      const seconds = String(commitCount % 60).padStart(2, "0");
      const stamp = `2026-01-01T00:${minutes}:${seconds}Z`;
      await git(["commit", "-m", message], { GIT_AUTHOR_DATE: stamp, GIT_COMMITTER_DATE: stamp });
      return (await git(["rev-parse", "HEAD"])).trim();
    },
    async tag(name) {
      await git(["tag", name]);
    },
    async remote(url) {
      await git(["remote", "add", "origin", url]);
    },
    write(file, content) {
      return writeFile(join(dir, file), content, "utf8");
    },
    cleanup() {
      return rm(dir, { recursive: true, force: true });
    },
  };
}
