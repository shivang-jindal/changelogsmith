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
      json: false,
      suggestVersion: false,
      help: false,
    });
  });

  it("parses every flag", () => {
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
      "--suggest-version",
    ]);
    assert.ok(result.ok);
    assert.equal(result.args.from, "v1.0.0");
    assert.equal(result.args.to, "v1.1.0");
    assert.equal(result.args.out, "NOTES.md");
    assert.equal(result.args.version, "2.0.0");
    assert.equal(result.args.json, true);
    assert.equal(result.args.suggestVersion, true);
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
