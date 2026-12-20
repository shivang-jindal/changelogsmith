#!/usr/bin/env node
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "./args.ts";
import {
  buildJsonReport,
  countEntries,
  formatDate,
  groupCommits,
  labelIdentity,
  renderSection,
  upsertSection,
} from "./changelog.ts";
import { parseCommit } from "./conventional.ts";
import {
  buildRange,
  getCommits,
  getGitVersion,
  getRemoteUrl,
  GitError,
  isGitRepo,
  latestVersionTag,
  type VersionTag,
} from "./git.ts";
import { compareUrl, normalizeRemoteUrl } from "./links.ts";
import { parseVersion, suggestVersion } from "./semver.ts";
import { renderTemplate, templateErrors } from "./template.ts";

const HELP = `changelogsmith - Keep a Changelog from Conventional Commits, zero dependencies

Usage:
  changelogsmith [options]

Options:
  --from <ref>        start of the range (default: latest version tag before --to)
  --to <ref>          end of the range (default: HEAD)
  --out <file>        changelog file to update (default: CHANGELOG.md)
  --version <x.y.z>   version label for the new section (default: Unreleased)
  --date <YYYY-MM-DD> release date to write instead of today
  --template <file>   render the section with a custom template (see below)
  --dry-run           print the new section and exit (writes nothing)
  --suggest-version   print the next version implied by the commits and exit
  --json              print the parsed commits as JSON and exit (writes nothing)
  -h, --help          show this help

Commit types:
  feat -> Added        fix -> Fixed           perf -> Performance
  refactor -> Changed  docs -> Docs          revert -> Removed
  security type or scope -> Security
  chore, test, build, ci and style are left out unless they are breaking

Template placeholders:
  {{version}} {{date}} {{compareUrl}} {{heading}} {{sections}} {{entries}}
  {{count}} {{repository}} - unknown placeholders are rejected.
  Example: "## {{version}} ({{date}})\n\n{{sections}}\n"

Examples:
  changelogsmith --version 1.4.0
  changelogsmith --from v1.2.0 --to v1.3.0 --version 1.3.0
  changelogsmith --template release.md --version 1.4.0
  changelogsmith --suggest-version
  changelogsmith --json

Exit codes:
  0  success
  1  nothing written (no entries in range) or a git/filesystem error
  2  bad usage
`;

export interface CliIO {
  cwd: string;
  now: () => Date;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): string | null {
  if (error instanceof Error && "code" in error) {
    const code = (error as Error & { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

async function readChangelog(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null;
    throw error;
  }
}

/** Temp file + rename so a crash cannot leave a half-written changelog. */
async function writeChangelog(path: string, content: string): Promise<void> {
  const directory = dirname(path);
  const temporary = join(
    directory,
    `.${basename(path)}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`,
  );
  try {
    await writeFile(temporary, content, "utf8");
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
}

export async function run(argv: readonly string[], io: CliIO): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    io.stderr(`changelogsmith: ${parsed.error}\nRun "changelogsmith --help" for usage.\n`);
    return 2;
  }
  const args = parsed.args;
  if (args.help) {
    io.stdout(HELP);
    return 0;
  }

  try {
    await getGitVersion(io.cwd);
  } catch {
    io.stderr(
      "changelogsmith: git was not found on PATH\nInstall git (https://git-scm.com) and run changelogsmith inside a repository.\n",
    );
    return 1;
  }

  if (!(await isGitRepo(io.cwd))) {
    io.stderr(
      `changelogsmith: ${io.cwd} is not inside a git working tree\nRun it from a git checkout, or create one with "git init".\n`,
    );
    return 1;
  }

  const to = args.to;
  let tag: VersionTag | null = null;
  try {
    tag = await latestVersionTag(io.cwd, to);
  } catch {
    tag = null; // an invalid --to fails below with the real git error
  }

  const from = args.from ?? tag?.tag ?? null;
  const range = buildRange(from, to);

  let rawCommits;
  try {
    rawCommits = await getCommits(io.cwd, range);
  } catch (error) {
    if (error instanceof GitError) {
      const detail = error.stderr.trim() || error.message;
      io.stderr(
        `changelogsmith: git could not read ${range ?? "the history"}: ${detail}\nCheck that the refs exist and that --from/--to point at commits or tags.\n`,
      );
      return 1;
    }
    throw error;
  }

  const commits = rawCommits.map(parseCommit);
  const sections = groupCommits(commits);
  const included = countEntries(sections);
  const skipped = commits.length - included;

  const repository = normalizeRemoteUrl(await getRemoteUrl(io.cwd));
  const baseVersion =
    args.from !== null && parseVersion(args.from) !== null ? args.from : (tag?.tag ?? "0.0.0");
  const suggestion = suggestVersion(baseVersion, commits);

  const date = args.date ?? formatDate(io.now());
  const compare = repository !== null && from !== null ? compareUrl(repository, from, to) : null;
  const versionLabel = args.version ?? "Unreleased";

  if (args.json) {
    const report = buildJsonReport({
      from,
      to,
      version: versionLabel,
      date,
      repository,
      compareUrl: compare,
      suggestion,
      sections,
      skipped,
    });
    io.stdout(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  }

  if (args.suggestVersion) {
    io.stdout(`${suggestion.version}\n`);
    return 0;
  }

  if (included === 0) {
    io.stderr(
      `changelogsmith: no changelog entries in ${range ?? "the repository history"}\n` +
        "Nothing was written. Add Conventional Commits (feat:, fix:, ...) or pick another range with --from/--to.\n",
    );
    return 1;
  }

  if (skipped > 0) {
    io.stderr(
      `changelogsmith: note: ${skipped} commit(s) were left out (chore/test/build/ci/style or not Conventional Commits)\n`,
    );
  }

  const sectionOptions = {
    version: args.version,
    date: args.version !== null ? date : null,
    compareUrl: compare,
    repository,
    sections,
  };
  let section: string;
  if (args.template !== null) {
    let template: string;
    try {
      template = await readFile(args.template, "utf8");
    } catch (error) {
      io.stderr(`changelogsmith: cannot read template ${args.template}: ${errorMessage(error)}\n`);
      return 1;
    }
    const errors = templateErrors(template);
    if (errors.length > 0) {
      for (const message of errors) io.stderr(`changelogsmith: template ${args.template}: ${message}\n`);
      return 2;
    }
    section = renderTemplate(template.trimEnd(), sectionOptions);
  } else {
    section = renderSection(sectionOptions);
  }

  if (args.dryRun) {
    io.stdout(`${section}\n`);
    return 0;
  }

  let existing: string | null;
  try {
    existing = await readChangelog(args.out);
  } catch (error) {
    io.stderr(`changelogsmith: cannot read ${args.out}: ${errorMessage(error)}\n`);
    return 1;
  }

  try {
    await writeChangelog(args.out, upsertSection(existing, section, labelIdentity(versionLabel)));
  } catch (error) {
    const hint =
      errorCode(error) === "ENOENT"
        ? "\nThe output directory does not exist; create it or pass another --out."
        : "";
    io.stderr(`changelogsmith: cannot write ${args.out}: ${errorMessage(error)}${hint}\n`);
    return 1;
  }

  io.stdout(
    `changelogsmith: wrote ${included} entr${included === 1 ? "y" : "ies"} to ${args.out} (${versionLabel})\n`,
  );
  return 0;
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const exitCode = await run(process.argv.slice(2), {
    cwd: process.cwd(),
    now: () => new Date(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
  process.exitCode = exitCode;
}
