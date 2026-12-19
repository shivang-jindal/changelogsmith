import type { ChangeGroup, ParsedCommit, RawCommit } from "./types.ts";

const HEADER = /^([A-Za-z][A-Za-z0-9_-]*)(?:\(([^()\r\n]*)\))?(!)?:[ \t]+(.+)$/;
const GIT_REVERT = /^Revert "(.+)"$/;
const BREAKING_LINE = /^BREAKING[ -]CHANGE:[ \t]*(.*)$/i;
const GENERIC_FOOTER = /^[A-Za-z][A-Za-z0-9-]*(?::[ \t]+|[ \t]+#)/;

const SKIPPED_TYPES = new Set(["chore", "test", "build", "ci", "style"]);

const TYPE_GROUPS: Readonly<Record<string, ChangeGroup>> = {
  feat: "Added",
  fix: "Fixed",
  perf: "Performance",
  refactor: "Changed",
  docs: "Docs",
  revert: "Removed",
};

/**
 * Map a commit type (and scope) to a Keep a Changelog group.
 * Returns null for commits that should stay out of the changelog.
 */
export function groupFor(type: string | null, scope: string | null, breaking: boolean): ChangeGroup | null {
  if (type === null) return null;

  const normalizedScope = scope?.toLowerCase() ?? null;
  if (type === "security" || normalizedScope === "security") return "Security";

  const mapped = TYPE_GROUPS[type];
  if (mapped !== undefined) return mapped;

  if (SKIPPED_TYPES.has(type)) return breaking ? "Changed" : null;

  // Unknown conventional types are still changes, so they are not dropped.
  return "Changed";
}

/**
 * Collect the text of every BREAKING CHANGE / BREAKING-CHANGE footer,
 * including continuation lines until the next footer starts.
 */
export function collectBreakingNotes(body: string): string[] {
  const notes: string[] = [];
  let current: string[] | null = null;

  const flush = (): void => {
    if (current === null) return;
    const note = current.join("\n").trim();
    if (note !== "") notes.push(note);
    current = null;
  };

  for (const line of body.split("\n")) {
    const breaking = BREAKING_LINE.exec(line);
    if (breaking) {
      flush();
      current = [breaking[1] ?? ""];
      continue;
    }
    if (GENERIC_FOOTER.test(line)) {
      flush();
      continue;
    }
    if (current !== null) current.push(line);
  }
  flush();

  return notes;
}

export function parseCommit(raw: RawCommit): ParsedCommit {
  const body = raw.body.replace(/\r\n/g, "\n");
  const subject = raw.subject.replace(/\r$/, "").trim();
  const breakingNotes = collectBreakingNotes(body);

  const header = HEADER.exec(subject);
  if (header) {
    const type = (header[1] ?? "").toLowerCase();
    const scopeText = (header[2] ?? "").trim();
    const scope = scopeText === "" ? null : scopeText;
    const bang = header[3] === "!";
    const description = (header[4] ?? "").trim();
    const breaking = bang || breakingNotes.length > 0;
    return {
      ...raw,
      subject,
      body,
      type,
      scope,
      description,
      breaking,
      breakingNotes,
      group: groupFor(type, scope, breaking),
    };
  }

  // git revert writes `Revert "feat: the original subject"` by default.
  const revert = GIT_REVERT.exec(subject);
  if (revert) {
    const description = (revert[1] ?? "").trim();
    const breaking = breakingNotes.length > 0;
    return {
      ...raw,
      subject,
      body,
      type: "revert",
      scope: null,
      description,
      breaking,
      breakingNotes,
      group: groupFor("revert", null, breaking),
    };
  }

  return {
    ...raw,
    subject,
    body,
    type: null,
    scope: null,
    description: subject,
    breaking: breakingNotes.length > 0,
    breakingNotes,
    group: null,
  };
}
