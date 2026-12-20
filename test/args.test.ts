import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseArgs } from "../src/args.ts";

describe("parseArgs", () => {
  it("returns the defaults for no arguments", () => {
    const result = parseArgs([]);
    assert.ok(result.ok);
    assert.deepEqual(result.args, {
      from: null,
      to: "HEAD",
      out: "CHANGELOG.md",
      version: null,
      date: null,
      template: null,
      json: false,
      dryRun: false,
      suggestVersion: false,
      help: false,
    });
  });

  it("parses range, file and output flags", () => {
    const result = parseArgs([
      "--from",
      "v1.0.0",
      "--to",
      "v1.1.0",
      "--out",
      "NOTES.md",
      "--version",
      "v2.0.0",
      "--json",
    ]);
    assert.ok(result.ok);
    assert.equal(result.args.from, "v1.0.0");
    assert.equal(result.args.to, "v1.1.0");
    assert.equal(result.args.out, "NOTES.md");
    assert.equal(result.args.version, "2.0.0");
    assert.equal(result.args.json, true);
  });

  it("parses --suggest-version, --dry-run and --date", () => {
    const suggest = parseArgs(["--suggest-version"]);
    assert.ok(suggest.ok);
    assert.equal(suggest.args.suggestVersion, true);

    const preview = parseArgs(["--dry-run", "--date", "2024-02-29"]);
    assert.ok(preview.ok);
    assert.equal(preview.args.dryRun, true);
    assert.equal(preview.args.date, "2024-02-29");
  });

  it("rejects impossible dates", () => {
    const result = parseArgs(["--date", "2024-02-30"]);
    assert.ok(!result.ok);
    assert.match(result.error, /--date must be a real date/);
  });

  it("rejects conflicting output modes", () => {
    assert.equal(parseArgs(["--json", "--suggest-version"]).ok, false);
    assert.equal(parseArgs(["--json", "--dry-run"]).ok, false);
    assert.equal(parseArgs(["--suggest-version", "--dry-run"]).ok, false);
  });

  it("accepts --flag=value syntax", () => {
    const result = parseArgs(["--from=v1.0.0", "--out=docs/CHANGELOG.md"]);
    assert.ok(result.ok);
    assert.equal(result.args.from, "v1.0.0");
    assert.equal(result.args.out, "docs/CHANGELOG.md");
  });

  it("rejects a value flag without a value", () => {
    const result = parseArgs(["--from"]);
    assert.ok(!result.ok);
    assert.match(result.error, /--from needs a value/);
  });

  it("rejects a value that is actually the next flag", () => {
    const result = parseArgs(["--from", "--json"]);
    assert.ok(!result.ok);
    assert.match(result.error, /--from needs a value/);
  });

  it("rejects unknown options", () => {
    const result = parseArgs(["--bogus"]);
    assert.ok(!result.ok);
    assert.match(result.error, /unknown option: --bogus/);
  });

  it("rejects positional arguments", () => {
    const result = parseArgs(["CHANGELOG.md"]);
    assert.ok(!result.ok);
    assert.match(result.error, /unexpected argument/);
  });

  it("rejects an invalid --version", () => {
    const result = parseArgs(["--version", "one"]);
    assert.ok(!result.ok);
    assert.match(result.error, /--version must be a semantic version/);
  });

  it("treats -h as help", () => {
    const result = parseArgs(["-h"]);
    assert.ok(result.ok);
    assert.equal(result.args.help, true);
  });

  it("lets the last repeated flag win", () => {
    const result = parseArgs(["--to", "v1.0.0", "--to", "v2.0.0"]);
    assert.ok(result.ok);
    assert.equal(result.args.to, "v2.0.0");
  });
});
