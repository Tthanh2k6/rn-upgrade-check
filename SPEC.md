# rn-upgrade-check — spec (written by Claude, 11/11/2026)

Small zero-dependency Node.js CLI (Node >= 20, ESM, uses global fetch) that reads a React Native / Expo app's package.json and reports which dependencies will hurt an upgrade, using the public React Native Directory API.

## Data source
GET https://reactnative.directory/api/libraries?search=<pkg>&limit=10 → JSON {libraries:[...], total}. Pick the entry whose `npmPkg` equals the package name EXACTLY (search is fuzzy; if no exact match → status "not in directory").
Fields used per library: `newArchitecture` (true/false/undefined), `newArchitectureNote`, `unmaintained` (true/undefined), `alternatives` (string[]), `expoGo`, `github.isArchived`, `github.hasNativeCode`, `npm.latestRelease`, `npm.latestReleaseDate`.

## CLI
`rn-upgrade-check [path-to-package.json] [--json] [--fail-on <list>] [--include-dev] [--concurrency N]`
- default path ./package.json; checks `dependencies` (plus `devDependencies` with --include-dev).
- skip packages that are not RN libraries? No: query all, but mark "not in directory" quietly (not an error).
- concurrency default 5; 1 retry on network error/429 (respect Retry-After seconds, max 10 s); per-request timeout 15 s via AbortController.
- verdict per package (first match wins): `ARCHIVED` (github.isArchived) > `UNMAINTAINED` (unmaintained true) > `NO_NEW_ARCH` (hasNativeCode true and newArchitecture === false) > `NEW_ARCH_UNKNOWN` (hasNativeCode true and newArchitecture undefined) > `STALE` (latestReleaseDate older than 18 months) > `OK`; plus `NOT_FOUND`.
- text output: aligned table (package | installed range | verdict | last release date | alternatives) sorted by severity, then a one-line summary of counts. No colors when not a TTY or when NO_COLOR is set.
- `--json`: print array of objects {name, range, verdict, newArchitecture, unmaintained, archived, hasNativeCode, latestRelease, latestReleaseDate, alternatives, note}.
- `--fail-on archived,unmaintained,no-new-arch,stale` → exit code 1 if any package has one of those verdicts; otherwise 0. Exit 2 on usage errors / unreadable package.json.
- `--now <ISO date>` hidden flag for deterministic tests of STALE.

## Files
- package.json (name rn-upgrade-check, version 0.1.0, type module, bin, engines node>=20, license MIT, author "Trung Thanh Tran", repository github.com/Tthanh2k6/rn-upgrade-check, scripts.test = "node --test"), zero dependencies.
- src/cli.js (arg parsing, output), src/check.js (pure logic: verdict(), pickExact(), runWithConcurrency(), fetchLibrary(fetchImpl)), bin/rn-upgrade-check.js (shebang, calls cli).
- test/*.test.js with node:test + assert, mocking fetch (no network in tests): exact-match picking from fuzzy results, each verdict, precedence, NOT_FOUND, retry on 429 with Retry-After, --fail-on exit codes, --json shape, devDependencies flag, unreadable file exit 2. At least 15 tests.
- test/fixtures/sample-package.json: a realistic Expo SDK 49 dependency list (expo ^49, react-native 0.72.6, react-native-snap-carousel, react-native-elements, @react-navigation/material-bottom-tabs, expo-av, react-native-reanimated, firebase).
- README.md: what it does, install (`npx rn-upgrade-check`), example output (mark it clearly as example from the fixture with mocked data until a real run is pasted), flags, how verdicts are decided, data source + credit to React Native Directory, limits (directory data can be incomplete or outdated; JS-only packages have no new-arch flag; it does not read lockfiles or native code). LICENSE MIT (2026, Trung Thanh Tran). .gitignore node_modules.
- .github/workflows/ci.yml: node 20 and 22, `npm test` on push and pull_request.

Rules: no network in tests; no secrets; plain readable code; no extra dependencies.
