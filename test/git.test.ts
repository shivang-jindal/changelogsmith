import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRange, getCommits, getRemoteUrl, hasCommits, isGitRepo, latestVersionTag, parseLog } from "../src/git.ts";
import { createTempRepo, hasGit } from "./helpers/repo.ts";

describe("parseLog", () => {
  it("parses the NUL/RS separated log format", () => {
    const output = `abc123\x001234567\x00feat: one\x00body one\x1e\ndef456\x00defg123\x00fix: two\x00\x1e\n`;
    assert.deepEqual(parseLog(output), [
      { hash: "abc123", shortHash: "1234567", subject: "feat: one", body: "body one" },
      { hash: "def456", shortHash: "defg123", subject: "fix: two", body: "" },
    ]);
  });

  it("returns nothing for empty output", () => {
    assert.deepEqual(parseLog(""), []);
  });

  it("normalises CRLF in bodies", () => {
    const [commit] = parseLog(`abc\x00123\x00fix: x\x00line one\r\nline two\x1e\n`);
    assert.equal(commit?.body, "line one\nline two");
  });
});

describe("buildRange", () => {
  it("returns null for full history up to HEAD", () => {
    assert.equal(buildRange(null, "HEAD"), null);
    assert.equal(buildRange(undefined, "HEAD"), null);
  });

  it("returns the ref alone when there is no from", () => {
    assert.equal(buildRange(null, "v2.0.0"), "v2.0.0");
  });

  it("builds from..to when both are present", () => {
    assert.equal(buildRange("v1.0.0", "HEAD"), "v1.0.0..HEAD");
    assert.equal(buildRange("v1.0.0", "v2.0.0"), "v1.0.0..v2.0.0");
  });
});

const gitReady = await hasGit();

describe("git integration", { skip: gitReady ? false : "git is not available on PATH" }, () => {
  it("detects a repository and its commits", async () => {
    const repo = await createTempRepo();
    try {
      assert.equal(await isGitRepo(repo.dir), true);
      assert.equal(await hasCommits(repo.dir), false);
      assert.deepEqual(await getCommits(repo.dir, null), []);
      await repo.commit("feat: first");
      assert.equal(await hasCommits(repo.dir), true);
      assert.equal((await getCommits(repo.dir, null)).length, 1);
    } finally {
      await repo.cleanup();
    }
  });

  it("reports a plain directory as not a repository", async () => {
    const repo = await createTempRepo();
    try {
      const nested = `${repo.dir}-not-a-repo`;
      assert.equal(await isGitRepo(nested), false);
    } finally {
      await repo.cleanup();
    }
  });

  it("skips merge commits", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: base");
      await repo.git(["checkout", "-b", "side"]);
      await repo.commit("fix: on the side");
      await repo.git(["checkout", "main"]);
      await repo.commit("docs: on main");
      await repo.git(["merge", "--no-ff", "side", "-m", "feat: merge the side branch"]);
      const subjects = (await getCommits(repo.dir, null)).map((commit) => commit.subject);
      assert.equal(subjects.length, 3);
      assert.ok(!subjects.includes("feat: merge the side branch"));
    } finally {
      await repo.cleanup();
    }
  });

  it("limits the log to a from..to range", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      await repo.commit("feat: two");
      await repo.tag("v1.0.0");
      await repo.commit("fix: three");
      const subjects = (await getCommits(repo.dir, "v1.0.0..HEAD")).map((commit) => commit.subject);
      assert.deepEqual(subjects, ["fix: three"]);
    } finally {
      await repo.cleanup();
    }
  });

  it("finds the latest semantic version tag and ignores other tags", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      await repo.tag("v1.0.0");
      await repo.commit("feat: two");
      await repo.tag("nightly");
      await repo.tag("v1.10.0");
      await repo.tag("v1.9.0");
      const latest = await latestVersionTag(repo.dir, "HEAD");
      assert.equal(latest?.tag, "v1.10.0");
    } finally {
      await repo.cleanup();
    }
  });

  it("reads the origin remote", async () => {
    const repo = await createTempRepo();
    try {
      assert.equal(await getRemoteUrl(repo.dir), null);
      await repo.remote("git@github.com:owner/repo.git");
      assert.equal(await getRemoteUrl(repo.dir), "git@github.com:owner/repo.git");
    } finally {
      await repo.cleanup();
    }
  });

  it("surfaces an actionable error for an unknown ref", async () => {
    const repo = await createTempRepo();
    try {
      await repo.commit("feat: one");
      await assert.rejects(getCommits(repo.dir, "nope..HEAD"), /git log/);
    } finally {
      await repo.cleanup();
    }
  });
});
