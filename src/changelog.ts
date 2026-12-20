import { commitUrl } from "./links.ts";
import { parseVersion, type VersionSuggestion } from "./semver.ts";
import type { ChangeGroup, ChangelogSection, ParsedCommit } from "./types.ts";

export const GROUP_ORDER: readonly ChangeGroup[] = [
  "Added",
  "Changed",
  "Fixed",
  "Performance",
  "Removed",
  "Security",
  "Docs",
];

export function groupCommits(commits: readonly ParsedCommit[]): ChangelogSection[] {
  const buckets = new Map<ChangeGroup, ParsedCommit[]>();
  for (const commit of commits) {
    if (commit.group === null) continue;
    const bucket = buckets.get(commit.group) ?? [];
    bucket.push(commit);
    buckets.set(commit.group, bucket);
  }
  return GROUP_ORDER.filter((group) => buckets.has(group)).map((title) => ({
    title,
    commits: buckets.get(title) ?? [],
  }));
}

export function countEntries(sections: readonly ChangelogSection[]): number {
  return sections.reduce((total, section) => total + section.commits.length, 0);
}

/** YYYY-MM-DD in UTC, so output does not depend on the machine's timezone. */
export function formatDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatEntry(commit: ParsedCommit, repository: string | null): string {
  const parts: string[] = [];
  if (commit.breaking) parts.push("**BREAKING:**");
  if (commit.scope !== null) parts.push(`**${commit.scope}:**`);
  parts.push(commit.description);
  const reference = repository !== null ? `[${commit.shortHash}](${commitUrl(repository, commit.hash)})` : commit.shortHash;
  return `- ${parts.join(" ")} (${reference})`;
}

export interface RenderOptions {
  /** Version label, or null for an Unreleased section. */
  version: string | null;
  /** Release date (YYYY-MM-DD), only rendered for released versions. */
  date: string | null;
  compareUrl: string | null;
  repository: string | null;
  sections: readonly ChangelogSection[];
}

export function renderSection(options: RenderOptions): string {
  const body = sectionBody(options.sections, options.repository);
  return body === '' ? sectionHeading(options) : `${sectionHeading(options)}\n\n${body}`;
}

/** The default `## [version](compare) - date` heading. */
export function sectionHeading(options: RenderOptions): string {
  const label = options.version ?? "Unreleased";
  const suffix = options.version !== null && options.date !== null ? ` - ${options.date}` : "";
  return options.compareUrl !== null ? `## [${label}](${options.compareUrl})${suffix}` : `## [${label}]${suffix}`;
}

/** Grouped `### Title` blocks with their entries. */
export function sectionBody(sections: readonly ChangelogSection[], repository: string | null): string {
  return sections
    .map((section) =>
      [`### ${section.title}`, "", ...section.commits.map((commit) => formatEntry(commit, repository))].join("\n"),
    )
    .join("\n\n");
}

/** Every entry in group order, without the group headings. */
export function allEntries(sections: readonly ChangelogSection[], repository: string | null): string {
  return sections.flatMap((section) => section.commits.map((commit) => formatEntry(commit, repository))).join("\n");
}

/**
 * Identity used to decide whether a changelog section already exists.
 * `v1.2.0`, `[1.2.0](link) - 2026-01-01` and `1.2.0` all share one identity.
 */
export function labelIdentity(label: string): string {
  const trimmed = label.trim();
  if (trimmed.toLowerCase() === "unreleased") return "unreleased";
  const firstToken = trimmed.split(/\s+/)[0] ?? trimmed;
  const version = parseVersion(trimmed) ?? parseVersion(firstToken);
  if (version !== null) {
    const core = `${version.major}.${version.minor}.${version.patch}`;
    return version.prerelease.length > 0 ? `${core}-${version.prerelease.join(".")}` : core;
  }
  return trimmed.toLowerCase();
}

interface Heading {
  index: number;
  label: string;
}

/** Level-2 headings outside fenced code blocks. */
function findHeadings(document: string): Heading[] {
  const headings: Heading[] = [];
  let offset = 0;
  let fence: string | null = null;

  for (const line of document.split("\n")) {
    const trimmed = line.trimStart();
    const fenceMatch = /^(```+|~~~+)/.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? "";
      if (fence === null) fence = marker;
      else if (trimmed.startsWith(fence)) fence = null;
    } else if (fence === null && /^##[ \t]+\S/.test(line)) {
      const text = line.replace(/^##[ \t]+/, "").trim();
      const bracketed = /^\[([^\]]+)\]/.exec(text);
      const label = bracketed ? (bracketed[1] ?? text) : (text.split(/\s+/)[0] ?? text);
      headings.push({ index: offset, label });
    }
    offset += line.length + 1;
  }
  return headings;
}

function joinBlocks(before: string, section: string, after: string): string {
  const head = before.trim() === "" ? "" : `${before.replace(/[ \t]*\n+$/, "")}\n\n`;
  const suffix = after.replace(/^\n+/, "");
  if (suffix.trim() === "") return `${head}${section}\n`;
  const tail = suffix.endsWith("\n") ? suffix : `${suffix}\n`;
  return `${head}${section}\n\n${tail}`;
}

/**
 * Insert the section at the top (after any preamble) or replace the existing
 * section with the same identity, so re-running for the same version is
 * idempotent instead of appending duplicates.
 */
export function upsertSection(existing: string | null, section: string, identity: string): string {
  const sectionText = section.trim();

  if (existing === null || existing.trim() === "") {
    return `# Changelog\n\n${sectionText}\n`;
  }

  const usesCrlf = existing.includes("\r\n");
  const document = usesCrlf ? existing.replace(/\r\n/g, "\n") : existing;
  const headings = findHeadings(document);
  const matchIndex = headings.findIndex((heading) => labelIdentity(heading.label) === identity);

  let result: string;
  if (matchIndex !== -1) {
    const start = headings[matchIndex]?.index ?? 0;
    const end = headings[matchIndex + 1]?.index ?? document.length;
    result = joinBlocks(document.slice(0, start), sectionText, document.slice(end));
  } else {
    const insertAt = headings[0]?.index ?? document.length;
    result = joinBlocks(document.slice(0, insertAt), sectionText, document.slice(insertAt));
  }

  return usesCrlf ? result.replace(/\n/g, "\r\n") : result;
}

export interface JsonCommit {
  hash: string;
  shortHash: string;
  type: string | null;
  scope: string | null;
  description: string;
  breaking: boolean;
  breakingNotes: string[];
  url: string | null;
}

export interface JsonSection {
  title: ChangeGroup;
  commits: JsonCommit[];
}

export interface JsonReport {
  from: string | null;
  to: string;
  version: string;
  date: string;
  repository: string | null;
  compareUrl: string | null;
  suggestedVersion: string;
  suggestedBump: VersionSuggestion["bump"];
  sections: JsonSection[];
  skipped: number;
}

export interface JsonReportOptions {
  from: string | null;
  to: string;
  version: string;
  date: string;
  repository: string | null;
  compareUrl: string | null;
  suggestion: VersionSuggestion;
  sections: readonly ChangelogSection[];
  skipped: number;
}

export function buildJsonReport(options: JsonReportOptions): JsonReport {
  return {
    from: options.from,
    to: options.to,
    version: options.version,
    date: options.date,
    repository: options.repository,
    compareUrl: options.compareUrl,
    suggestedVersion: options.suggestion.version,
    suggestedBump: options.suggestion.bump,
    sections: options.sections.map((section) => ({
      title: section.title,
      commits: section.commits.map((commit) => ({
        hash: commit.hash,
        shortHash: commit.shortHash,
        type: commit.type,
        scope: commit.scope,
        description: commit.description,
        breaking: commit.breaking,
        breakingNotes: commit.breakingNotes,
        url: options.repository !== null ? commitUrl(options.repository, commit.hash) : null,
      })),
    })),
    skipped: options.skipped,
  };
}
