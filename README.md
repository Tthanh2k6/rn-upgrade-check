# rn-upgrade-check

A Node.js CLI (Node 20 or newer, no dependencies) for React Native and Expo developers who are about to upgrade. It reads your `package.json`, looks each dependency up in the [React Native Directory](https://reactnative.directory) API, and lists the ones that are archived, unmaintained, or without New Architecture support. Output is a table or JSON, and `--fail-on` makes it usable as a CI check.

## Run it

```bash
git clone https://github.com/Tthanh2k6/rn-upgrade-check.git
node rn-upgrade-check/bin/rn-upgrade-check.js path/to/your/project
```

The argument is a `package.json` or a project directory. With no argument it reads `./package.json`.

## Example

Run on 16 November 2026 against the `package.json` of a sibling project, [expo-upgrade-casebook](https://github.com/Tthanh2k6/expo-upgrade-casebook) (40 dependencies, about 2 seconds). Rows sorted by severity, shortened here:

```text
$ node ~/code/rn-upgrade-check/bin/rn-upgrade-check.js ~/code/expo-upgrade-casebook
Package                                   | Installed Range          | Verdict          | Last Release | Alternatives
------------------------------------------+--------------------------+------------------+--------------+---------------------------------
react-native-flash-message                | ^0.4.0                   | ARCHIVED         | 2023-08-09   | -
@rneui/base                               | 4.0.0-rc.7               | UNMAINTAINED     | 2026-01-19   | @rn-vui/base
react-native-snap-carousel                | yadigarbz/react-nativ... | UNMAINTAINED     | 2020-05-27   | react-native-reanimated-carousel
expo-splash-screen                        | ~58.0.14                 | NEW_ARCH_UNKNOWN | 2026-11-11   | -
redux-persist                             | ^6.0.0                   | STALE            | 2019-09-02   | -
...
react-native                              | 0.88.1                   | NOT_FOUND        | -            | -

Summary: 40 packages (1 ARCHIVED, 5 UNMAINTAINED, 0 NO_NEW_ARCH, 1 NEW_ARCH_UNKNOWN, 2 STALE, 26 OK, 5 NOT_FOUND)
```

`NOT_FOUND` means the directory has no exact entry for that name. In this run that was `react`, `react-native`, `firebase`, `dotenv` and `watchman`. Check those by hand.

## Options

```text
rn-upgrade-check [path-to-package.json] [--json] [--fail-on <list>] [--include-dev] [--concurrency N]
```

| Option | Default | Effect |
| :--- | :--- | :--- |
| `--json` | off | Print a JSON array (`name`, `range`, `verdict`, `newArchitecture`, `unmaintained`, `archived`, `hasNativeCode`, `latestRelease`, `latestReleaseDate`, `alternatives`, `note`). |
| `--fail-on <list>` | none | Exit with code 1 if any package has one of these verdicts: `archived`, `unmaintained`, `no-new-arch`, `new-arch-unknown`, `stale`, `ok`, `not-found`. |
| `--include-dev` | off | Also check `devDependencies`. |
| `--concurrency <N>` | 5 | Parallel requests to the directory API. |
| `-h`, `-v` | | Help, version. |

Exit codes: `0` no match, `1` a `--fail-on` verdict matched (or the API failed), `2` bad arguments or unreadable `package.json`. The table has no colors when output is not a terminal or `NO_COLOR` is set.

CI example:

```bash
node rn-upgrade-check/bin/rn-upgrade-check.js . --fail-on archived,unmaintained,no-new-arch
```

## How verdicts are decided

For each package the first matching rule wins:

1. `ARCHIVED`: the GitHub repository is archived.
2. `UNMAINTAINED`: the directory marks it unmaintained.
3. `NO_NEW_ARCH`: it has native code and the New Architecture flag is `false`.
4. `NEW_ARCH_UNKNOWN`: it has native code and the directory has no New Architecture flag.
5. `STALE`: the latest npm release is more than 18 months old.
6. `OK`: none of the above.

`NOT_FOUND` is used when the directory has no entry whose `npmPkg` equals the package name. The search is fuzzy, so the tool ignores every result that is not an exact match. The New Architecture flag comes from the manual `newArchitecture` field when present, otherwise from the detected `github.newArchitecture`.

Each package is one request to `https://reactnative.directory/api/libraries?search=<pkg>&limit=10`, with a 15 second timeout and one retry on a network error or HTTP 429.

## Limits

- The directory is community-maintained. Entries can be missing or behind npm.
- Packages without native code get no `NO_NEW_ARCH` or `NEW_ARCH_UNKNOWN` verdict.
- It reads only `package.json`. It does not look at lockfiles, `node_modules`, `ios/` or `android/`, and it does not check whether the installed version works with your React Native version.

## Tests

`npm test` runs 22 tests offline.

## License

[MIT](./LICENSE). Data comes from the [React Native Directory](https://github.com/react-native-community/directory) maintainers' work.
