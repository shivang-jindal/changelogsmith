import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { commitUrl, compareUrl, normalizeRemoteUrl } from "../src/links.ts";

describe("normalizeRemoteUrl", () => {
  it("normalises an https remote and strips .git", () => {
    assert.equal(normalizeRemoteUrl("https://github.com/shivang-jindal/changelogsmith.git"), "https://github.com/shivang-jindal/changelogsmith");
  });

  it("normalises a trailing slash", () => {
    assert.equal(normalizeRemoteUrl("https://github.com/owner/repo/"), "https://github.com/owner/repo");
    assert.equal(normalizeRemoteUrl("https://github.com/owner/repo.git/"), "https://github.com/owner/repo");
  });

  it("normalises scp-style ssh remotes", () => {
    assert.equal(normalizeRemoteUrl("git@github.com:owner/repo.git"), "https://github.com/owner/repo");
  });

  it("normalises ssh:// remotes", () => {
    assert.equal(normalizeRemoteUrl("ssh://git@github.com/owner/repo.git"), "https://github.com/owner/repo");
  });

  it("normalises git:// remotes", () => {
    assert.equal(normalizeRemoteUrl("git://github.com/owner/repo.git"), "https://github.com/owner/repo");
  });

  it("ignores deeper paths after owner/repo", () => {
    assert.equal(normalizeRemoteUrl("https://github.com/owner/repo/tree/main"), "https://github.com/owner/repo");
  });

  it("returns null for non-GitHub hosts", () => {
    assert.equal(normalizeRemoteUrl("https://gitlab.com/owner/repo.git"), null);
    assert.equal(normalizeRemoteUrl("git@bitbucket.org:owner/repo.git"), null);
  });

  it("returns null for empty or unparsable remotes", () => {
    assert.equal(normalizeRemoteUrl(null), null);
    assert.equal(normalizeRemoteUrl(undefined), null);
    assert.equal(normalizeRemoteUrl("   "), null);
    assert.equal(normalizeRemoteUrl("not a url"), null);
  });
});

describe("link builders", () => {
  it("builds a commit URL", () => {
    assert.equal(commitUrl("https://github.com/o/r", "abc123"), "https://github.com/o/r/commit/abc123");
  });

  it("builds a compare URL", () => {
    assert.equal(compareUrl("https://github.com/o/r", "v1.0.0", "HEAD"), "https://github.com/o/r/compare/v1.0.0...HEAD");
  });
});
