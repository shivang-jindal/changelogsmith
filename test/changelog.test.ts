import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildJsonReport,
  formatDate,
  groupCommits,
  labelIdentity,
  renderSection,
  upsertSection,
} from "../src/changelog.ts";
import type { ChangeGroup, ParsedCommit } from "../src/types.ts";

const FIXTURES = join(import.meta.dirname, "fixtures");
const REPOSITORY = "https://github.com/owner/repo";
const HASH = "1234567890abcdef1234567890abcdef12345678";

function commit(overrides: Partial<ParsedCommit> = {}): ParsedCommit {
  return {
    hash: HASH,
    shortHash: "1234567",
    subject: "feat: add thing",
    body: "",
    type: "feat",
    scope: null,
    description: "add thing",
    breaking: false,
    breakingNotes: [],
    group: "Added",
    ...overrides,
  };
}

function identityOf(group: ChangeGroup): ParsedCommit {
  return commit({ group, description: `${group} thing` });
}

describe("groupCommits", () => {
  it("orders sections the Keep a Changelog way, regardless of commit order", () => {
    const sections = groupCommits([
      identityOf("Docs"),
      identityOf("Security"),
      identityOf("Added"),
      identityOf("Fixed"),
      identityOf("Removed"),
      identityOf("Performance"),
      identityOf("Changed"),
    ]);
    assert.deepEqual(
      sections.map((section) => section.title),
      ["Added", "Changed", "Fixed", "Performance", "Removed", "Security", "Docs"],
    );
  });

  it("skips commits without a group", () => {
    const sections = groupCommits([commit({ group: null }), identityOf("Fixed")]);
    assert.equal(sections.length, 1);
    assert.equal(sections[0]?.title, "Fixed");
  });

  it("groups several commits under one section", () => {
    const sections = groupCommits([identityOf("Added"), identityOf("Added")]);
    assert.equal(sections[0]?.commits.length, 2);
  });

  it("returns nothing for no commits", () => {
    assert.deepEqual(groupCommits([]), []);
  });
});

describe("renderSection", () => {
  it("renders scoped entries with commit links", () => {
    const markdown = renderSection({
      version: "1.2.0",
      date: "2026-12-19",
      compareUrl: `${REPOSITORY}/compare/v1.1.0...v1.2.0`,
      repository: REPOSITORY,
      sections: groupCommits([commit({ scope: "api", description: "add endpoint" })]),
    });
    assert.match(markdown, /^## \[1\.2\.0\]\(https:\/\/github\.com\/owner\/repo\/compare\/v1\.1\.0\.\.\.v1\.2\.0\) - 2026-12-19$/m);
    assert.match(markdown, /^### Added$/m);
    assert.match(markdown, new RegExp(`^- \\*\\*api:\\*\\* add endpoint \\(\\[1234567\\]\\(${REPOSITORY}/commit/${HASH}\\)\\)$`, "m"));
  });

  it("renders plain hashes when there is no repository", () => {
    const markdown = renderSection({
      version: null,
      date: null,
      compareUrl: null,
      repository: null,
      sections: groupCommits([commit({ scope: null })]),
    });
    assert.match(markdown, /^## \[Unreleased\]$/m);
    assert.match(markdown, /^- add thing \(1234567\)$/m);
  });

  it("marks breaking changes", () => {
    const markdown = renderSection({
      version: null,
      date: null,
      compareUrl: null,
      repository: null,
      sections: groupCommits([commit({ breaking: true, description: "drop old api" })]),
    });
    assert.match(markdown, /^- \*\*BREAKING:\*\* drop old api \(1234567\)$/m);
  });

  it("omits the date for unreleased sections", () => {
    const markdown = renderSection({
      version: null,
      date: "2026-12-19",
      compareUrl: null,
      repository: null,
      sections: [],
    });
    assert.equal(markdown, "## [Unreleased]");
  });
});

describe("formatDate", () => {
  it("formats in UTC so the machine timezone cannot change the date", () => {
    assert.equal(formatDate(new Date("2026-12-19T23:30:00-05:00")), "2026-12-20");
    assert.equal(formatDate(new Date("2026-01-02T00:00:00Z")), "2026-01-02");
  });
});

describe("labelIdentity", () => {
  it("treats v prefixes, brackets and links as the same version", () => {
    assert.equal(labelIdentity("1.2.0"), "1.2.0");
    assert.equal(labelIdentity("v1.2.0"), "1.2.0");
    assert.equal(labelIdentity("1.2.0 - 2026-01-01"), "1.2.0");
    assert.equal(labelIdentity("Unreleased"), "unreleased");
    assert.equal(labelIdentity("unreleased"), "unreleased");
  });

  it("keeps prereleases distinct", () => {
    assert.notEqual(labelIdentity("1.2.0-rc.1"), labelIdentity("1.2.0"));
  });
});

describe("upsertSection", () => {
  const section = (version: string) => `## [${version}]\n\n### Added\n\n- ${version} thing`;

  it("creates a Keep a Changelog file when none exists", () => {
    const result = upsertSection(null, section("1.0.0"), "1.0.0");
    assert.equal(result, `# Changelog\n\n${section("1.0.0")}\n`);
  });

  it("treats a blank file as a new changelog", () => {
    assert.match(upsertSection("  \n\n", section("1.0.0"), "1.0.0"), /^# Changelog\n\n## \[1\.0\.0\]/);
  });

  it("prepends a new section before older releases, keeping the preamble", async () => {
    const existing = await readFile(join(FIXTURES, "CHANGELOG.existing.md"), "utf8");
    const result = upsertSection(existing, section("2.0.0"), "2.0.0");
    assert.ok(result.startsWith("# Changelog\n\nAll notable changes"));
    assert.ok(result.indexOf("## [2.0.0]") < result.indexOf("## [1.0.0]"));
    assert.match(result, /the first release/);
  });

  it("replaces the same version instead of duplicating it (idempotent)", () => {
    const first = upsertSection("# Changelog\n\n## [1.2.0]\n\n### Added\n\n- old", section("1.2.0"), "1.2.0");
    const second = upsertSection(first, section("1.2.0"), "1.2.0");
    assert.equal(second, first);
    assert.equal(second.match(/## \[1\.2\.0\]/g)?.length, 1);
    assert.ok(!second.includes("- old"));
  });

  it("replaces Unreleased on a re-run", () => {
    const first = upsertSection(null, section("Unreleased").replace("[Unreleased]", "[Unreleased]"), "unreleased");
    const second = upsertSection(first, `## [Unreleased]\n\n### Fixed\n\n- new`, "unreleased");
    assert.equal(second.match(/## \[Unreleased\]/g)?.length, 1);
    assert.ok(second.includes("- new"));
  });

  it("matches linked and v-prefixed headings", () => {
    const linked = upsertSection(
      "# Changelog\n\n## [1.2.0](https://github.com/o/r/compare/v1.1.0...v1.2.0) - 2026-01-01\n\n### Added\n\n- old",
      section("1.2.0"),
      "1.2.0",
    );
    assert.equal(linked.match(/## \[1\.2\.0\]/g)?.length, 1);
    assert.ok(!linked.includes("- old"));

    const prefixed = upsertSection("# Changelog\n\n## v1.2.0 - 2026-01-01\n\n- old", section("1.2.0"), "1.2.0");
    assert.ok(prefixed.includes("## [1.2.0]"));
    assert.ok(!prefixed.includes("## v1.2.0"));
    assert.ok(!prefixed.includes("- old"));
  });

  it("keeps unrelated sections untouched", () => {
    const existing = "# Changelog\n\n## [1.1.0] - 2026-02-02\n\n- eleven\n\n## [1.0.0] - 2026-01-01\n\n- ten\n";
    const result = upsertSection(existing, section("1.1.0"), "1.1.0");
    assert.ok(result.includes("## [1.0.0] - 2026-01-01\n\n- ten"));
    assert.ok(!result.includes("- eleven"));
  });

  it("appends after the preamble when there are no sections yet", () => {
    const result = upsertSection("# Changelog\n\nSome intro.\n", section("1.0.0"), "1.0.0");
    assert.ok(result.startsWith("# Changelog\n\nSome intro.\n\n## [1.0.0]"));
  });

  it("preserves CRLF line endings from a real fixture file", async () => {
    const existing = await readFile(join(FIXTURES, "CHANGELOG.crlf.md"), "utf8");
    assert.ok(existing.includes("\r\n"));
    const result = upsertSection(existing, section("2.0.0"), "2.0.0");
    assert.equal(result.replace(/\r\n/g, "").includes("\n"), false);
    assert.ok(result.includes("## [2.0.0]"));
    assert.ok(result.indexOf("## [2.0.0]") < result.indexOf("## [1.0.0]"));
  });

  it("does not treat headings inside code fences as sections", () => {
    const existing = "# Changelog\n\n```md\n## [9.9.9]\n```\n";
    const result = upsertSection(existing, section("1.0.0"), "1.0.0");
    const fenced = result.indexOf("## [9.9.9]");
    const inserted = result.indexOf("## [1.0.0]");
    assert.ok(fenced !== -1 && inserted > fenced);
  });
});

describe("buildJsonReport", () => {
  it("shapes commits, links and the suggestion", () => {
    const report = buildJsonReport({
      from: "v1.0.0",
      to: "HEAD",
      version: "1.1.0",
      date: "2026-12-19",
      repository: REPOSITORY,
      compareUrl: `${REPOSITORY}/compare/v1.0.0...HEAD`,
      suggestion: { version: "1.1.0", bump: "minor" },
      sections: groupCommits([commit({ scope: "api" })]),
      skipped: 2,
    });
    assert.equal(report.from, "v1.0.0");
    assert.equal(report.suggestedVersion, "1.1.0");
    assert.equal(report.suggestedBump, "minor");
    assert.equal(report.skipped, 2);
    assert.equal(report.sections[0]?.title, "Added");
    assert.equal(report.sections[0]?.commits[0]?.url, `${REPOSITORY}/commit/${HASH}`);
  });

  it("leaves URLs null without a repository", () => {
    const report = buildJsonReport({
      from: null,
      to: "HEAD",
      version: "Unreleased",
      date: "2026-12-19",
      repository: null,
      compareUrl: null,
      suggestion: { version: "0.0.1", bump: "patch" },
      sections: groupCommits([commit()]),
      skipped: 0,
    });
    assert.equal(report.sections[0]?.commits[0]?.url, null);
  });
});
