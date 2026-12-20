import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { RenderOptions } from "../src/changelog.ts";
import type { ParsedCommit } from "../src/types.ts";
import { renderTemplate, templateErrors } from "../src/template.ts";
import { runCli } from "./helpers/cli.ts";
import { createTempRepo, hasGit } from "./helpers/repo.ts";

const gitReady = await hasGit();

function commit(overrides: Partial<ParsedCommit> = {}): ParsedCommit {
  return {
    hash: "abcdef1234567890",
    shortHash: "abcdef1",
    subject: "feat(api): add endpoint",
    body: "",
    type: "feat",
    scope: "api",
    description: "add endpoint",
    breaking: false,
    breakingNotes: [],
    group: "Added",
    ...overrides,
  };
}

const OPTIONS: RenderOptions = {
  version: "1.2.0",
  date: "2026-12-20",
  compareUrl: "https://github.com/o/r/compare/v1.1.0...v1.2.0",
  repository: "https://github.com/o/r",
  sections: [
    { title: "Added", commits: [commit()] },
    { title: "Fixed", commits: [commit({ hash: "1234567890", shortHash: "1234567", scope: null, description: "handle empty input", group: "Fixed" })] },
  ],
};

describe("templates", () => {
  it("accepts every documented placeholder and plain text", () => {
    assert.deepEqual(templateErrors("## {{version}} ({{date}})\n\n{{sections}}\n"), []);
    assert.deepEqual(templateErrors("no placeholders at all"), []);
  });

  it("rejects unknown placeholders and names the known ones", () => {
    const errors = templateErrors("{{version}} {{nope}}");
    assert.equal(errors.length, 1);
    assert.match(errors[0]!, /unknown placeholder "\{\{nope\}\}"/);
    assert.match(errors[0]!, /known: version, date, compareUrl/);
  });

  it("fills every placeholder from the rendered section", () => {
    const template = [
      "# {{version}} on {{date}}",
      "url: {{compareUrl}}",
      "repo: {{repository}}",
      "count: {{count}}",
      "heading: {{heading}}",
      "entries:",
      "{{entries}}",
    ].join("\n");
    const output = renderTemplate(template, OPTIONS);
    assert.match(output, /^# 1\.2\.0 on 2026-12-20/);
    assert.match(output, /url: https:\/\/github\.com\/o\/r\/compare\/v1\.1\.0\.\.\.v1\.2\.0/);
    assert.match(output, /repo: https:\/\/github\.com\/o\/r/);
    assert.match(output, /count: 2/);
    assert.match(output, /heading: ## \[1\.2\.0\]\(https:\/\/github\.com\/o\/r\/compare/);
    assert.match(output, /- \*\*api:\*\* add endpoint \(\[abcdef1\]\(https:\/\/github\.com\/o\/r\/commit\/abcdef1234567890\)\)/);
  });

  it("renders sections grouped and entries flat", () => {
    const grouped = renderTemplate("{{sections}}", OPTIONS);
    assert.match(grouped, /^### Added\n\n- \*\*api:\*\* add endpoint/);
    assert.match(grouped, /\n\n### Fixed\n\n- handle empty input/);

    const flat = renderTemplate("{{entries}}", OPTIONS);
    assert.doesNotMatch(flat, /###/);
    assert.equal(flat.split("\n").length, 2);
  });

  it("leaves date empty for an unreleased section", () => {
    const output = renderTemplate("date=[{{date}}] version={{version}}", {
      ...OPTIONS,
      version: null,
      date: null,
      compareUrl: null,
    });
    assert.equal(output, "date=[] version=Unreleased");
  });
});

describe("--template", { skip: gitReady ? false : "git is not available on PATH" }, () => {
  it("writes a custom template into CHANGELOG.md", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat(api): add endpoint");
      await repo.commit("fix: handle empty input");
      await writeFile(join(repo.dir, "release.tpl"), "## {{version}} - {{date}}\n\n{{sections}}\n");

      const result = await runCli(["--template", "release.tpl", "--version", "1.2.0", "--date", "2026-12-20"], repo.dir);
      assert.equal(result.code, 0, result.stderr);
      const changelog = await readFile(join(repo.dir, "CHANGELOG.md"), "utf8");
      assert.match(changelog, /## 1\.2\.0 - 2026-12-20/);
      assert.match(changelog, /### Added/);
      assert.match(changelog, /### Fixed/);
    } finally {
      await repo.cleanup();
    }
  });

  it("--dry-run prints the template without writing", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      await writeFile(join(repo.dir, "tpl.md"), "count={{count}} version={{version}}\n{{entries}}\n");
      const result = await runCli(["--template", "tpl.md", "--dry-run"], repo.dir);
      assert.equal(result.code, 0, result.stderr);
      assert.match(result.stdout, /count=1 version=Unreleased/);
      await assert.rejects(readFile(join(repo.dir, "CHANGELOG.md"), "utf8"));
    } finally {
      await repo.cleanup();
    }
  });

  it("rejects unknown placeholders with exit code 2", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      await writeFile(join(repo.dir, "tpl.md"), "{{nope}}\n");
      const result = await runCli(["--template", "tpl.md", "--dry-run"], repo.dir);
      assert.equal(result.code, 2);
      assert.match(result.stderr, /unknown placeholder "\{\{nope\}\}"/);
    } finally {
      await repo.cleanup();
    }
  });

  it("a missing template file exits 1", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      const result = await runCli(["--template", "missing.md", "--dry-run"], repo.dir);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /cannot read template missing\.md/);
    } finally {
      await repo.cleanup();
    }
  });

  it("cannot be combined with --json or --suggest-version", async () => {
    const result = await runCli(["--template", "tpl.md", "--json"], process.cwd());
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--template cannot be combined with --json or --suggest-version/);
  });

  it("is documented in --help", async () => {
    const result = await runCli(["--help"], process.cwd());
    assert.match(result.stdout, /--template <file>/);
    assert.match(result.stdout, /\{\{sections\}\}/);
  });
});
