import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runCli } from "./helpers/cli.ts";
import { createTempRepo, hasGit } from "./helpers/repo.ts";

const gitReady = await hasGit();

describe("cli help and usage", () => {
  it("prints usage and every flag", async () => {
    const result = await runCli(["--help"], process.cwd());
    assert.equal(result.code, 0);
    assert.match(result.stdout, /Usage:/);
    for (const flag of ["--from", "--to", "--out", "--version", "--date", "--suggest-version", "--json", "--dry-run", "--help"]) {
      assert.ok(result.stdout.includes(flag), `help should mention ${flag}`);
    }
  });

  it("rejects unknown options with exit code 2", async () => {
    const result = await runCli(["--bogus"], process.cwd());
    assert.equal(result.code, 2);
    assert.match(result.stderr, /unknown option: --bogus/);
  });

  it("rejects an invalid --version with exit code 2", async () => {
    const result = await runCli(["--version", "one"], process.cwd());
    assert.equal(result.code, 2);
    assert.match(result.stderr, /--version must be a semantic version/);
  });
});

describe("cli in a repository", { skip: gitReady ? false : "git is not available on PATH" }, () => {
  it("writes CHANGELOG.md with grouped, linked entries", async () => {
    const repo = await createTempRepo();
    try {
      await repo.remote("https://github.com/owner/repo.git");
      const featHash = await repo.commit("feat(api): add endpoint");
      await repo.commit("fix: handle empty input");
      await repo.commit("docs: explain ranges");

      const result = await runCli([], repo.dir);
      assert.equal(result.code, 0, result.stderr);

      const changelog = await readFile(join(repo.dir, "CHANGELOG.md"), "utf8");
      assert.match(changelog, /^# Changelog$/m);
      assert.match(changelog, /^## \[Unreleased\]$/m);
      for (const heading of ["### Added", "### Fixed", "### Docs"]) {
        assert.ok(changelog.includes(heading), heading);
      }
      assert.ok(changelog.includes("- **api:** add endpoint"));
      assert.match(
        changelog,
        new RegExp(`\\[[0-9a-f]{7,40}\\]\\(https://github\\.com/owner/repo/commit/${featHash}\\)`),
      );
    } finally {
      await repo.cleanup();
    }
  });

  it("replaces the Unreleased section on a second run instead of duplicating it", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: first");
      assert.equal((await runCli([], repo.dir)).code, 0);
      await repo.commit("fix: second");
      assert.equal((await runCli([], repo.dir)).code, 0);

      const changelog = await readFile(join(repo.dir, "CHANGELOG.md"), "utf8");
      assert.equal(changelog.match(/## \[Unreleased\]/g)?.length, 1);
      assert.ok(changelog.includes("- second ("));
      assert.ok(changelog.includes("- first ("));
    } finally {
      await repo.cleanup();
    }
  });

  it("writes a dated version section with a compare link from the latest tag", async () => {
    const repo = await createTempRepo();
    try {
      await repo.remote("https://github.com/owner/repo.git");
      await repo.commit("feat: one");
      await repo.tag("v1.0.0");
      await repo.commit("feat: two");

      const result = await runCli(["--version", "1.1.0"], repo.dir);
      assert.equal(result.code, 0, result.stderr);

      const changelog = await readFile(join(repo.dir, "CHANGELOG.md"), "utf8");
      assert.match(
        changelog,
        /^## \[1\.1\.0\]\(https:\/\/github\.com\/owner\/repo\/compare\/v1\.0\.0\.\.\.HEAD\) - \d{4}-\d{2}-\d{2}$/m,
      );
      assert.ok(changelog.includes("- two ("));
      assert.ok(!changelog.includes("- one ("));
    } finally {
      await repo.cleanup();
    }
  });

  it("prints a JSON report with --json and writes no file", async () => {
    const repo = await createTempRepo();
    try {
      await repo.remote("https://github.com/owner/repo.git");
      await repo.commit("feat: one");
      await repo.tag("v1.0.0");
      await repo.commit("feat(ui): two");
      await repo.commit("fix: three");

      const result = await runCli(["--json"], repo.dir);
      assert.equal(result.code, 0, result.stderr);
      const report = JSON.parse(result.stdout) as {
        from: string;
        to: string;
        repository: string;
        suggestedVersion: string;
        suggestedBump: string;
        sections: { title: string; commits: { scope: string | null }[] }[];
      };
      assert.equal(report.from, "v1.0.0");
      assert.equal(report.to, "HEAD");
      assert.equal(report.repository, "https://github.com/owner/repo");
      assert.equal(report.suggestedVersion, "1.1.0");
      assert.equal(report.suggestedBump, "minor");
      assert.deepEqual(report.sections.map((section) => section.title), ["Added", "Fixed"]);
      assert.equal(report.sections[0]?.commits[0]?.scope, "ui");
      await assert.rejects(readFile(join(repo.dir, "CHANGELOG.md"), "utf8"));
    } finally {
      await repo.cleanup();
    }
  });

  it("suggests the next version", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      await repo.tag("v1.2.3");
      await repo.commit("fix: small");

      const patch = await runCli(["--suggest-version"], repo.dir);
      assert.equal(patch.code, 0, patch.stderr);
      assert.equal(patch.stdout.trim(), "1.2.4");

      await repo.commit("feat!: big change");
      const major = await runCli(["--suggest-version"], repo.dir);
      assert.equal(major.stdout.trim(), "2.0.0");
    } finally {
      await repo.cleanup();
    }
  });

  it("honours --from and --to", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      await repo.tag("v1.0.0");
      await repo.commit("feat: two");
      await repo.tag("v2.0.0");
      await repo.commit("feat: three");

      const result = await runCli(["--from", "v1.0.0", "--to", "v2.0.0"], repo.dir);
      assert.equal(result.code, 0, result.stderr);
      const changelog = await readFile(join(repo.dir, "CHANGELOG.md"), "utf8");
      assert.ok(changelog.includes("- two ("));
      assert.ok(!changelog.includes("- three ("));
      assert.ok(!changelog.includes("- one ("));
    } finally {
      await repo.cleanup();
    }
  });

  it("previews a dated section with --dry-run without writing", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: preview me");
      const result = await runCli(["--dry-run", "--version", "1.0.0", "--date", "2020-01-02"], repo.dir);
      assert.equal(result.code, 0, result.stderr);
      assert.match(result.stdout, /^## \[1\.0\.0\] - 2020-01-02$/m);
      assert.match(result.stdout, /### Added/);
      assert.match(result.stdout, /preview me/);
      await assert.rejects(readFile(join(repo.dir, "CHANGELOG.md"), "utf8"));
    } finally {
      await repo.cleanup();
    }
  });

  it("writes to the path given by --out", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      const result = await runCli(["--out", "NOTES.md"], repo.dir);
      assert.equal(result.code, 0, result.stderr);
      assert.match(await readFile(join(repo.dir, "NOTES.md"), "utf8"), /## \[Unreleased\]/);
    } finally {
      await repo.cleanup();
    }
  });

  it("fails with a hint when the --out directory does not exist", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      const result = await runCli(["--out", join("missing", "CHANGELOG.md")], repo.dir);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /output directory does not exist/);
    } finally {
      await repo.cleanup();
    }
  });

  it("exits 1 and writes nothing when there are no entries", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("chore: tidy up");
      const result = await runCli([], repo.dir);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /no changelog entries/);
      await assert.rejects(readFile(join(repo.dir, "CHANGELOG.md"), "utf8"));
    } finally {
      await repo.cleanup();
    }
  });
});

describe("cli outside a repository", () => {
  it("exits 1 with an actionable message", async () => {
    const dir = await mkdtemp(join(tmpdir(), "changelogsmith-plain-"));
    try {
      const result = await runCli([], dir);
      assert.equal(result.code, 1);
      assert.match(result.stderr, /not inside a git working tree/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
