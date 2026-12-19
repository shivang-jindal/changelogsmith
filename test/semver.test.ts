import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bumpVersion, compareVersions, formatVersion, parseVersion, suggestVersion } from "../src/semver.ts";
import type { ChangeGroup, ParsedCommit } from "../src/types.ts";

function version(input: string) {
  const parsed = parseVersion(input);
  assert.ok(parsed, `expected ${input} to parse`);
  return parsed;
}

function commit(options: { type?: string; breaking?: boolean; group?: ChangeGroup | null } = {}): ParsedCommit {
  return {
    hash: "a".repeat(40),
    shortHash: "aaaaaaa",
    subject: "",
    body: "",
    type: options.type ?? "fix",
    scope: null,
    description: "something",
    breaking: options.breaking ?? false,
    breakingNotes: [],
    group: options.group === undefined ? "Fixed" : options.group,
  };
}

describe("parseVersion", () => {
  it("parses a plain version", () => {
    assert.deepEqual(parseVersion("1.2.3"), { major: 1, minor: 2, patch: 3, prerelease: [], build: [] });
  });

  it("accepts a v prefix and surrounding whitespace", () => {
    assert.deepEqual(parseVersion("  v1.2.3 "), { major: 1, minor: 2, patch: 3, prerelease: [], build: [] });
  });

  it("parses prerelease and build metadata", () => {
    const parsed = version("1.2.3-rc.1+build.5");
    assert.deepEqual(parsed.prerelease, ["rc", "1"]);
    assert.deepEqual(parsed.build, ["build", "5"]);
  });

  it("rejects non-semver strings", () => {
    for (const input of ["1.2", "abc", "1.2.3.4", "", "v", "1.2.x"]) {
      assert.equal(parseVersion(input), null, input);
    }
  });

  it("rejects numbers that cannot be represented exactly", () => {
    assert.equal(parseVersion("99999999999999999999.0.0"), null);
  });

  it("rejects leading zeros in the core and numeric prerelease identifiers", () => {
    for (const input of ["01.2.3", "1.02.3", "1.2.03", "1.2.3-01"]) {
      assert.equal(parseVersion(input), null, input);
    }
    assert.ok(parseVersion("1.2.3+01"));
  });
});

describe("formatVersion", () => {
  it("round-trips prerelease and build", () => {
    assert.equal(formatVersion(version("1.2.3-rc.1+build.5")), "1.2.3-rc.1+build.5");
  });

  it("drops a v prefix", () => {
    assert.equal(formatVersion(version("v1.2.3")), "1.2.3");
  });
});

describe("compareVersions", () => {
  it("orders by major, minor and patch", () => {
    assert.equal(compareVersions(version("2.0.0"), version("1.99.99")), 1);
    assert.equal(compareVersions(version("1.1.0"), version("1.0.9")), 1);
    assert.equal(compareVersions(version("1.0.0"), version("1.0.1")), -1);
    assert.equal(compareVersions(version("1.2.3"), version("1.2.3")), 0);
  });

  it("orders prereleases per semver", () => {
    const order = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-beta", "1.0.0-rc.1", "1.0.0"];
    for (let index = 0; index + 1 < order.length; index += 1) {
      assert.equal(compareVersions(version(order[index] ?? ""), version(order[index + 1] ?? "")), -1, `${order[index]} < ${order[index + 1]}`);
    }
  });

  it("sorts numeric identifiers before alphanumeric ones", () => {
    assert.equal(compareVersions(version("1.0.0-1"), version("1.0.0-alpha")), -1);
  });
});

describe("bumpVersion", () => {
  it("bumps major, minor and patch", () => {
    assert.equal(formatVersion(bumpVersion(version("1.2.3"), "major")), "2.0.0");
    assert.equal(formatVersion(bumpVersion(version("1.2.3"), "minor")), "1.3.0");
    assert.equal(formatVersion(bumpVersion(version("1.2.3"), "patch")), "1.2.4");
  });

  it("drops prerelease and build metadata", () => {
    assert.equal(formatVersion(bumpVersion(version("1.2.3-rc.1+build"), "patch")), "1.2.4");
  });
});

describe("suggestVersion", () => {
  it("suggests a major bump for breaking changes", () => {
    const result = suggestVersion("1.4.2", [commit({ type: "fix" }), commit({ type: "feat", breaking: true, group: "Added" })]);
    assert.deepEqual(result, { version: "2.0.0", bump: "major" });
  });

  it("suggests a minor bump for features", () => {
    const result = suggestVersion("1.4.2", [commit({ type: "fix" }), commit({ type: "feat", group: "Added" })]);
    assert.deepEqual(result, { version: "1.5.0", bump: "minor" });
  });

  it("suggests a patch bump for everything else", () => {
    const result = suggestVersion("1.4.2", [commit({ type: "fix" })]);
    assert.deepEqual(result, { version: "1.4.3", bump: "patch" });
  });

  it("does not bump when there are no entries", () => {
    const result = suggestVersion("1.4.2", [commit({ type: "chore", group: null })]);
    assert.deepEqual(result, { version: "1.4.2", bump: "none" });
  });

  it("falls back to 0.0.0 for an unparsable base", () => {
    assert.deepEqual(suggestVersion("not-a-version", [commit({ type: "feat", group: "Added" })]), {
      version: "0.1.0",
      bump: "minor",
    });
  });

  it("ignores commits without a group when deciding the bump", () => {
    const result = suggestVersion("1.0.0", [commit({ type: "feat", group: null })]);
    assert.equal(result.bump, "none");
  });
});
