# rn-upgrade-check

A zero-dependency Node.js CLI (`Node >= 20`) that inspects a React Native or Expo project's `package.json` and reports which dependencies may block or complicate an upgrade—using the public [React Native Directory](https://reactnative.directory) API.

## What It Does

Upgrading React Native or Expo SDK versions (especially when adopting the New Architecture) often stalls on third-party packages that are archived, unmaintained, incompatible with the New Architecture, or haven't released in years.

`rn-upgrade-check` reads your `dependencies` (and optionally `devDependencies`), queries React Native Directory for each package, picks the exact `npmPkg` match, and outputs either a severity-sorted terminal table or machine-readable JSON for CI pipelines.

## Installation & Quick Start

Run directly with `npx` (no installation required):

```bash
npx rn-upgrade-check
```

Or pass a specific `package.json` path and flags:

```bash
npx rn-upgrade-check ./path/to/package.json --fail-on archived,unmaintained,no-new-arch
```

## Example Output

Real run on 11 November 2026 against the `package.json` of [UltimateApp](https://github.com/disc-in/UltimateApp) at Expo SDK 49 (the starting point of [expo-upgrade-casebook](https://github.com/Tthanh2k6/expo-upgrade-casebook)). First rows of the table, sorted by severity, then the summary line:

```text
Package                                   | Installed Range          | Verdict          | Last Release | Alternatives
------------------------------------------+--------------------------+------------------+--------------+---------------------------------
react-native-flash-message                | ^0.4.0                   | ARCHIVED         | 2023-08-09   | -
@react-native-masked-view/masked-view     | 0.2.9                    | UNMAINTAINED     | 2024-11-04   | -
expo-av                                   | ~13.4.1                  | UNMAINTAINED     | 2025-12-05   | expo-audio, expo-video
react-native-collapsible                  | ^1.6.0                   | UNMAINTAINED     | 2024-08-27   | -
react-native-snap-carousel                | yadigarbz/react-nativ... | UNMAINTAINED     | 2020-05-27   | react-native-reanimated-carousel
expo-splash-screen                        | ~0.20.5                  | NEW_ARCH_UNKNOWN | 2026-11-03   | -
redux                                     | ^4.2.0                   | STALE            | 2023-12-23   | -
redux-persist                             | ^6.0.0                   | STALE            | 2019-09-02   | -
...
Summary: 37 packages (1 ARCHIVED, 4 UNMAINTAINED, 0 NO_NEW_ARCH, 1 NEW_ARCH_UNKNOWN, 2 STALE, 22 OK, 7 NOT_FOUND)
```

It took about 2 seconds for 37 packages. `NOT_FOUND` here covers packages the directory doesn't list (`react`, `react-native`, `firebase`, `dotenv`, the removed `@react-navigation/material-bottom-tabs` and the renamed `react-native-elements`), so read those by hand.

### Where the New Architecture flag comes from

React Native Directory has a manual `newArchitecture` field on some entries and an automatically detected `github.newArchitecture` on most. The manual field wins when present; otherwise the detected one is used.

## CLI Flags

```text
rn-upgrade-check [path-to-package.json] [--json] [--fail-on <list>] [--include-dev] [--concurrency N]
```

| Argument / Flag | Default | Description |
| :--- | :--- | :--- |
| `[path-to-package.json]` | `./package.json` | Path to a `package.json` file (or project directory). |
| `--json` | `false` | Print a JSON array of package check objects instead of a text table. |
| `--fail-on <list>` | *(none)* | Comma-separated list of verdicts (`archived,unmaintained,no-new-arch,new-arch-unknown,stale,not-found,ok`) that cause the CLI to exit with code `1`. |
| `--include-dev` | `false` | Check `devDependencies` in addition to `dependencies`. |
| `--concurrency <N>` | `5` | Maximum number of concurrent requests to the React Native Directory API. |
| `-h, --help` | - | Display usage information. |
| `-v, --version` | - | Print CLI version. |

### Exit Codes

- `0`: Completed with no matching `--fail-on` verdicts.
- `1`: One or more dependencies matched a verdict listed in `--fail-on` (or an unrecoverable API failure occurred).
- `2`: Usage error (invalid flags/arguments) or unreadable/invalid `package.json`.

## How Verdicts Are Decided

For each package found in the directory, the first matching condition wins:

1. **`ARCHIVED`**: `github.isArchived === true` — the GitHub repository is archived.
2. **`UNMAINTAINED`**: `unmaintained === true` — marked as unmaintained in React Native Directory.
3. **`NO_NEW_ARCH`**: `github.hasNativeCode === true` and the New Architecture flag is `false` — contains native code and does not support the New Architecture.
4. **`NEW_ARCH_UNKNOWN`**: `github.hasNativeCode === true` and no New Architecture flag at all — contains native code, but New Architecture compatibility is untested/unknown in the directory.
5. **`STALE`**: `npm.latestReleaseDate` is older than 18 months.
6. **`OK`**: None of the above issues apply.
7. **`NOT_FOUND`**: No exact `npmPkg` match exists in React Native Directory (common for general JavaScript utilities or core packages like `react-native`). Reported quietly at the bottom of the table.

## Data Source & Credit

All library metadata comes from the public [React Native Directory API](https://reactnative.directory):

```text
GET https://reactnative.directory/api/libraries?search=<pkg>&limit=10
```

Credit and thanks go to the [React Native Directory](https://github.com/react-native-community/directory) maintainers and contributors for curating metadata across the React Native ecosystem.

## Limitations

- **Directory coverage and freshness:** React Native Directory is community-maintained; entries can be incomplete, missing, or temporarily outdated compared to the latest npm releases.
- **JS-only packages:** Pure JavaScript packages without native code (`github.hasNativeCode !== true`) do not require a New Architecture flag and are not penalized when `newArchitecture` is omitted.
- **No lockfile or native code inspection:** This tool only reads `package.json` dependency ranges and queries the directory API; it does not parse `node_modules`, lockfiles (`yarn.lock`, `package-lock.json`, `pnpm-lock.yaml`), or local native source files (`ios/`, `android/`).

## License

[MIT](./LICENSE) © 2026 Trung Thanh Tran
