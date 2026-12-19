import type { ParsedCommit } from "./types.ts";

export interface Semver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  build: string[];
}

export type BumpKind = "major" | "minor" | "patch";

export interface VersionSuggestion {
  version: string;
  bump: BumpKind | "none";
}

const SEMVER_PATTERN =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:[0-9A-Za-z-]+)(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function toNumber(value: string): number | null {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

export function parseVersion(input: string): Semver | null {
  const match = SEMVER_PATTERN.exec(input.trim());
  if (!match) return null;
  const major = toNumber(match[1] ?? "");
  const minor = toNumber(match[2] ?? "");
  const patch = toNumber(match[3] ?? "");
  if (major === null || minor === null || patch === null) return null;
  const prerelease = match[4] ? match[4].split(".") : [];
  if (prerelease.some((identifier) => /^\d+$/.test(identifier) && identifier.length > 1 && identifier.startsWith("0"))) {
    return null;
  }
  return {
    major,
    minor,
    patch,
    prerelease,
    build: match[5] ? match[5].split(".") : [],
  };
}

export function formatVersion(version: Semver): string {
  const core = `${version.major}.${version.minor}.${version.patch}`;
  const prerelease = version.prerelease.length > 0 ? `-${version.prerelease.join(".")}` : "";
  const build = version.build.length > 0 ? `+${version.build.join(".")}` : "";
  return `${core}${prerelease}${build}`;
}

function compareIdentifiers(left: string, right: string): number {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) {
    const a = Number(left);
    const b = Number(right);
    return a === b ? 0 : a < b ? -1 : 1;
  }
  if (leftNumeric) return -1;
  if (rightNumeric) return 1;
  return left === right ? 0 : left < right ? -1 : 1;
}

export function compareVersions(left: Semver, right: Semver): number {
  const core = left.major - right.major || left.minor - right.minor || left.patch - right.patch;
  if (core !== 0) return core < 0 ? -1 : 1;

  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;

  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const a = left.prerelease[index];
    const b = right.prerelease[index];
    if (a === undefined && b === undefined) return 0;
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const comparison = compareIdentifiers(a, b);
    if (comparison !== 0) return comparison;
  }
  return 0;
}

export function bumpVersion(version: Semver, kind: BumpKind): Semver {
  switch (kind) {
    case "major":
      return { major: version.major + 1, minor: 0, patch: 0, prerelease: [], build: [] };
    case "minor":
      return { major: version.major, minor: version.minor + 1, patch: 0, prerelease: [], build: [] };
    case "patch":
      return { major: version.major, minor: version.minor, patch: version.patch + 1, prerelease: [], build: [] };
  }
}

export function suggestVersion(baseVersion: string, commits: readonly ParsedCommit[]): VersionSuggestion {
  const base = parseVersion(baseVersion) ?? { major: 0, minor: 0, patch: 0, prerelease: [], build: [] };
  const included = commits.filter((commit) => commit.group !== null);

  if (included.some((commit) => commit.breaking)) {
    return { version: formatVersion(bumpVersion(base, "major")), bump: "major" };
  }
  if (included.some((commit) => commit.type === "feat")) {
    return { version: formatVersion(bumpVersion(base, "minor")), bump: "minor" };
  }
  if (included.length > 0) {
    return { version: formatVersion(bumpVersion(base, "patch")), bump: "patch" };
  }
  return { version: formatVersion(base), bump: "none" };
}
