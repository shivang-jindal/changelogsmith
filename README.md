# changelogsmith

Keep a Changelog from Conventional Commits - one command reads your git history and writes the release section for you. Zero dependencies, no build step, no paid changelog service.

It is a free replacement for paid changelog generators and for hand-maintained release notes: commits are parsed, grouped, linked to GitHub, and merged into `CHANGELOG.md` without duplicates.

- Zero dependencies - runs directly on Node 24 with native TypeScript type stripping
- Parses Conventional Commits: types, scopes, `!` breaking markers and `BREAKING CHANGE` footers
- Groups into Keep a Changelog sections: Added, Changed, Fixed, Performance, Removed, Security, Docs
- Links commits and compares to your GitHub repository, read from `git remote get-url origin`
- Idempotent: re-running for the same version replaces the section instead of duplicating it
- `--suggest-version` computes the next semver (breaking = major, feat = minor, else patch)
- `--json` for scripts and dashboards
- Skips merge commits

## Requirements

- Node.js 24 or newer
- git on `PATH`

## Install

Not published to npm yet. Run it from a checkout:

```sh
git clone https://github.com/shivang-jindal/changelogsmith.git
cd changelogsmith
node src/cli.ts --help
# optional: put `changelogsmith` on your PATH
npm link
```

## Usage

```text
changelogsmith [--from tag] [--to HEAD] [--out CHANGELOG.md] [--version x.y.z] [--date YYYY-MM-DD] [--template file] [--dry-run] [--json] [--suggest-version]
```

| Flag                | Meaning                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| `--from <ref>`      | Start of the range. Default: the latest semver tag reachable from `--to` |
| `--to <ref>`        | End of the range. Default: `HEAD`                                        |
| `--out <file>`      | Changelog file to update. Default: `CHANGELOG.md`                        |
| `--version <x.y.z>` | Version label for the new section. Default: `Unreleased`                 |
| `--date <date>`     | Release date for the section. Default: today (UTC)                       |
| `--template <file>` | Render the section with a custom template (see below)                    |
| `--dry-run`         | Print the rendered section and exit (writes nothing)                     |
| `--suggest-version` | Print the next version implied by the commits and exit (writes nothing) |
| `--json`            | Print the parsed commits as JSON and exit (writes nothing)               |
| `-h`, `--help`      | Show help                                                               |

`--json`, `--suggest-version` and `--dry-run` are separate output modes and cannot be combined. `--date` is useful when backfilling an old release or when output must be reproducible:

Exit codes: `0` success, `1` nothing written or a git/filesystem error, `2` bad usage.

## Custom templates

`--template <file>` replaces the default Keep a Changelog block with your own text file. Placeholders are filled for the section being written:

| Placeholder | Value |
| --- | --- |
| `{{version}}` | Version label, or `Unreleased` |
| `{{date}}` | Release date, empty for `Unreleased` |
| `{{compareUrl}}` | Compare link, empty when there is no repository or range |
| `{{heading}}` | The default `## [version](compare) - date` line |
| `{{sections}}` | Grouped `### Added` blocks with their entries |
| `{{entries}}` | Every entry, flat, without group headings |
| `{{count}}` | Number of entries |
| `{{repository}}` | Repository URL, empty when there is no remote |

```md
<!-- release.tpl -->
## {{version}} - {{date}}

{{sections}}
```

```sh
changelogsmith --version 1.4.0 --template release.tpl
```

Unknown placeholders are rejected (exit 2) instead of being silently left in the file. The template is trimmed at the end, and it still goes through the normal section replacement, so re-running does not duplicate the version.

## Example

In a repository whose commits since `v1.0.0` include a breaking feature, a performance fix and a docs update:

```sh
changelogsmith --version 2.0.0
```

```markdown
# Changelog

## [2.0.0](https://github.com/shivang-jindal/changelogsmith-demo/compare/v1.0.0...HEAD) - 2026-12-19

### Added

- **BREAKING:** **api:** drop the legacy /v1 endpoint ([6a00b4a](https://github.com/shivang-jindal/changelogsmith-demo/commit/6a00b4a55e57584bb8ed797be0152f8d37ca3154))

### Performance

- skip parsing untouched files ([264cac2](https://github.com/shivang-jindal/changelogsmith-demo/commit/264cac29cb9177e30261aad03678d5cbe4fbeee2))

### Docs

- document the --from flag ([1366319](https://github.com/shivang-jindal/changelogsmith-demo/commit/1366319ee079e29b629dbb352dba4359e8453d53))
```

`chore: bump dev tooling` is not listed, and `changelogsmith --suggest-version` prints `2.0.0` for the same range.

Run it again for the same version and the section is replaced in place - the rest of the file is untouched:

```sh
changelogsmith --version 2.0.0   # updates the 2.0.0 section, no duplicate
changelogsmith                  # updates the [Unreleased] section
```

## What goes where

| Commit                                   | Section      |
| ---------------------------------------- | ------------ |
| `feat: ...`                              | Added        |
| `fix: ...`                               | Fixed        |
| `perf: ...`                              | Performance  |
| `refactor: ...`                          | Changed      |
| `docs: ...`                              | Docs         |
| `revert: ...` (and `Revert "..."`)        | Removed      |
| any type with scope `security`           | Security     |
| `chore`, `test`, `build`, `ci`, `style`   | left out     |
| any other conventional type              | Changed      |

Rules that follow from the table:

- A `security` type or scope wins over the type mapping, so `fix(security): ...` lands in Security.
- Breaking commits are never left out: `chore!: drop Node 20` appears under Changed.
- Merge commits and commits that are not Conventional Commits are skipped. The skipped count is reported in `--json` output.
- git's default revert message (`Revert "..."`) is recognised as a revert.

## Ranges and version suggestion

`--from` defaults to the latest semver tag reachable from `--to` (so you get the unreleased changes), and `--to` defaults to `HEAD`. No tags yet means the whole history.

`--suggest-version` prints the next version from the commits in the range, based on the latest version tag (or `--from` when it is a version): a breaking change bumps major, a `feat` bumps minor, any other entry bumps patch. An empty range does not bump.

## JSON output

```json
{
  "from": "v1.0.0",
  "to": "HEAD",
  "version": "2.0.0",
  "date": "2026-12-19",
  "repository": "https://github.com/owner/repo",
  "compareUrl": "https://github.com/owner/repo/compare/v1.0.0...HEAD",
  "suggestedVersion": "2.0.0",
  "suggestedBump": "major",
  "sections": [
    {
      "title": "Added",
      "commits": [
        {
          "hash": "6a00b4a55e57584bb8ed797be0152f8d37ca3154",
          "shortHash": "6a00b4a",
          "type": "feat",
          "scope": "api",
          "description": "drop the legacy /v1 endpoint",
          "breaking": true,
          "breakingNotes": [],
          "url": "https://github.com/owner/repo/commit/6a00b4a55e57584bb8ed797be0152f8d37ca3154"
        }
      ]
    }
  ],
  "skipped": 1
}
```

## Limits

- Links are only generated for `github.com` remotes. Other hosts get plain commit hashes rather than guessed URLs.
- The type-to-section mapping is fixed; there is no config file.
- One changelog per repository - no per-package changelogs in a monorepo.
- Only Conventional Commits (plus git's default revert message) are understood. Rewrite old history or accept the skipped count.
- Section dates default to the day you run the tool in UTC; `--date` overrides them.
- The compare link points at the resolved range (`from...to`), not at a tag that may not exist yet.
- Not published to npm yet.

## Layout

```text
src/
  cli.ts          argument dispatch, file output, exit codes
  args.ts         flag parsing
  conventional.ts Conventional Commits parsing and grouping
  changelog.ts    grouping, Markdown rendering, idempotent file merge, JSON report
  git.ts          git process calls (spawn, no dependencies)
  links.ts        GitHub remote normalisation and link building
  semver.ts       version parsing, comparison, bumping and suggestion
  types.ts        shared types
test/             node:test suites, temp-git-repo helpers and fixtures
```

## Tests

```sh
npm test
# or
node --test
```

The integration tests create throwaway git repositories and are skipped when `git` is not on `PATH`.

## License

MIT - see [LICENSE](LICENSE).
