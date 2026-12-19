import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectBreakingNotes, groupFor, parseCommit } from "../src/conventional.ts";
import type { RawCommit } from "../src/types.ts";

function raw(subject: string, body = ""): RawCommit {
  return { hash: "a".repeat(40), shortHash: "aaaaaaa", subject, body };
}

describe("parseCommit", () => {
  it("parses a feat with a scope and maps it to Added", () => {
    const commit = parseCommit(raw("feat(parser): support arrays"));
    assert.equal(commit.type, "feat");
    assert.equal(commit.scope, "parser");
    assert.equal(commit.description, "support arrays");
    assert.equal(commit.group, "Added");
    assert.equal(commit.breaking, false);
  });

  it("parses a fix without a scope and maps it to Fixed", () => {
    const commit = parseCommit(raw("fix: handle empty input"));
    assert.equal(commit.type, "fix");
    assert.equal(commit.scope, null);
    assert.equal(commit.group, "Fixed");
  });

  it("maps perf, refactor and docs to their groups", () => {
    assert.equal(parseCommit(raw("perf: faster startup")).group, "Performance");
    assert.equal(parseCommit(raw("refactor: split the parser")).group, "Changed");
    assert.equal(parseCommit(raw("docs: explain ranges")).group, "Docs");
  });

  it("maps revert to Removed", () => {
    assert.equal(parseCommit(raw("revert: add the cache back")).group, "Removed");
  });

  it("routes a security scope to Security", () => {
    assert.equal(parseCommit(raw("fix(security): validate tokens")).group, "Security");
    assert.equal(parseCommit(raw("feat(Security): rate limit")).group, "Security");
  });

  it("leaves chore, test, build, ci and style out", () => {
    for (const type of ["chore", "test", "build", "ci", "style"]) {
      assert.equal(parseCommit(raw(`${type}: routine work`)).group, null, type);
    }
  });

  it("keeps a breaking chore, under Changed", () => {
    const commit = parseCommit(raw("chore!: drop Node 20"));
    assert.equal(commit.breaking, true);
    assert.equal(commit.group, "Changed");
  });

  it("maps unknown conventional types to Changed", () => {
    assert.equal(parseCommit(raw("deps: bump the lockfile")).group, "Changed");
  });

  it("detects breaking changes written with a bang", () => {
    const commit = parseCommit(raw("feat(api)!: remove the old endpoint"));
    assert.equal(commit.breaking, true);
    assert.equal(commit.group, "Added");
  });

  it("detects a BREAKING CHANGE footer and keeps its note", () => {
    const commit = parseCommit(
      raw("fix: handle empty input", "The parser crashed on empty files.\n\nBREAKING CHANGE: input must now be a Buffer."),
    );
    assert.equal(commit.breaking, true);
    assert.deepEqual(commit.breakingNotes, ["input must now be a Buffer."]);
  });

  it("detects BREAKING-CHANGE case-insensitively", () => {
    const commit = parseCommit(raw("refactor: rename config", "breaking-change: config moved"));
    assert.equal(commit.breaking, true);
    assert.deepEqual(commit.breakingNotes, ["config moved"]);
  });

  it("captures multi-line breaking notes", () => {
    const commit = parseCommit(
      raw("feat: new config format", "BREAKING CHANGE: config moved\n\nIt now lives in config/app.json.\nSigned-off-by: A B <a@b.c>"),
    );
    assert.deepEqual(commit.breakingNotes, ["config moved\n\nIt now lives in config/app.json."]);
  });

  it("returns a null type for non-conventional subjects", () => {
    const commit = parseCommit(raw("Update readme"));
    assert.equal(commit.type, null);
    assert.equal(commit.group, null);
    assert.equal(commit.description, "Update readme");
  });

  it("recognises git's default revert message", () => {
    const commit = parseCommit(raw('Revert "feat: add widgets"'));
    assert.equal(commit.type, "revert");
    assert.equal(commit.group, "Removed");
    assert.equal(commit.description, "feat: add widgets");
  });

  it("handles CRLF bodies", () => {
    const commit = parseCommit(raw("fix: x", "line one\r\n\r\nBREAKING CHANGE: y\r\n"));
    assert.deepEqual(commit.breakingNotes, ["y"]);
  });

  it("keeps colons inside the description", () => {
    assert.equal(parseCommit(raw("feat: add a:b mapping")).description, "add a:b mapping");
  });

  it("treats an empty scope as no scope", () => {
    const commit = parseCommit(raw("feat(): odd"));
    assert.equal(commit.scope, null);
    assert.equal(commit.group, "Added");
  });

  it("lowercases the type but keeps the scope as written", () => {
    const commit = parseCommit(raw("Feat(API): thing"));
    assert.equal(commit.type, "feat");
    assert.equal(commit.scope, "API");
  });

  it("keeps unicode descriptions intact", () => {
    assert.equal(parseCommit(raw("feat(i18n): support 日本語 and emoji-free text")).description, "support 日本語 and emoji-free text");
  });
});

describe("groupFor", () => {
  it("returns null for a missing type", () => {
    assert.equal(groupFor(null, "api", false), null);
  });

  it("prefers Security over the type mapping", () => {
    assert.equal(groupFor("fix", "security", false), "Security");
  });
});

describe("collectBreakingNotes", () => {
  it("returns no notes for an ordinary body", () => {
    assert.deepEqual(collectBreakingNotes("Just some context.\n\nCloses #12"), []);
  });

  it("collects several breaking notes", () => {
    const notes = collectBreakingNotes("BREAKING CHANGE: first\n\nBREAKING-CHANGE: second");
    assert.deepEqual(notes, ["first", "second"]);
  });
});
