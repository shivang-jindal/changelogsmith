import { formatVersion, parseVersion } from "./semver.ts";

export const DEFAULT_OUT = "CHANGELOG.md";

export interface CliArgs {
  from: string | null;
  to: string;
  out: string;
  version: string | null;
  json: boolean;
  suggestVersion: boolean;
  help: boolean;
}

export type ParseArgsResult = { ok: true; args: CliArgs } | { ok: false; error: string };

const VALUE_FLAGS = new Set(["--from", "--to", "--out", "--version"]);

export function parseArgs(argv: readonly string[]): ParseArgsResult {
  const args: CliArgs = {
    from: null,
    to: "HEAD",
    out: DEFAULT_OUT,
    version: null,
    json: false,
    suggestVersion: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;

    if (token === "--help" || token === "-h") {
      args.help = true;
      continue;
    }
    if (token === "--json") {
      args.json = true;
      continue;
    }
    if (token === "--suggest-version") {
      args.suggestVersion = true;
      continue;
    }

    const equals = token.indexOf("=");
    const isLong = token.startsWith("--");
    const flag = isLong && equals !== -1 ? token.slice(0, equals) : token;
    const inlineValue = isLong && equals !== -1 ? token.slice(equals + 1) : null;

    if (VALUE_FLAGS.has(flag)) {
      let value = inlineValue;
      if (value === null) {
        index += 1;
        value = argv[index];
      }
      if (value === undefined || value === "" || (inlineValue === null && value.startsWith("--"))) {
        return { ok: false, error: `${flag} needs a value` };
      }

      if (flag === "--from") args.from = value;
      else if (flag === "--to") args.to = value;
      else if (flag === "--out") args.out = value;
      else {
        const version = parseVersion(value);
        if (version === null) {
          return { ok: false, error: `--version must be a semantic version like 1.4.0 (got "${value}")` };
        }
        args.version = formatVersion(version);
      }
      continue;
    }

    if (token.startsWith("-")) return { ok: false, error: `unknown option: ${token}` };
    return { ok: false, error: `unexpected argument: ${token}` };
  }

  return { ok: true, args };
}
