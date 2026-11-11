import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResult,
  fetchLibrary,
  parseRetryAfterMs,
  pickExact,
  runWithConcurrency,
  sortBySeverity,
  verdict,
} from '../src/check.js';

const NOW = '2026-11-11T00:00:00.000Z';

test('pickExact selects only the exact npmPkg match from fuzzy results', () => {
  const payload = {
    total: 3,
    libraries: [
      { npmPkg: 'react-native-reanimated-carousel', newArchitecture: true },
      { npmPkg: 'react-native-reanimated', newArchitecture: true },
      { npmPkg: 'react-native-reanimated-table', newArchitecture: false },
    ],
  };

  const matched = pickExact(payload, 'react-native-reanimated');
  assert.ok(matched);
  assert.equal(matched.npmPkg, 'react-native-reanimated');
});

test('pickExact returns null when fuzzy search has no exact npmPkg match', () => {
  const libraries = [
    { npmPkg: 'expo-firebase-analytics' },
    { npmPkg: 'react-native-firebase' },
  ];

  assert.equal(pickExact(libraries, 'firebase'), null);
  assert.equal(pickExact({ libraries: [] }, 'firebase'), null);
  assert.equal(pickExact(null, 'firebase'), null);
});

test('verdict returns NOT_FOUND for null or undefined entry', () => {
  assert.equal(verdict(null, NOW), 'NOT_FOUND');
  assert.equal(verdict(undefined, NOW), 'NOT_FOUND');
});

test('verdict returns ARCHIVED when github.isArchived is true', () => {
  const entry = {
    npmPkg: 'react-native-snap-carousel',
    github: { isArchived: true, hasNativeCode: false },
    npm: { latestReleaseDate: '2026-09-01T00:00:00.000Z' },
  };
  assert.equal(verdict(entry, NOW), 'ARCHIVED');
});

test('verdict returns UNMAINTAINED when unmaintained is true', () => {
  const entry = {
    npmPkg: 'expo-av',
    unmaintained: true,
    newArchitecture: true,
    github: { isArchived: false, hasNativeCode: true },
    npm: { latestReleaseDate: '2026-08-01T00:00:00.000Z' },
  };
  assert.equal(verdict(entry, NOW), 'UNMAINTAINED');
});

test('verdict returns NO_NEW_ARCH when hasNativeCode is true and newArchitecture is false', () => {
  const entry = {
    npmPkg: 'legacy-native-module',
    newArchitecture: false,
    github: { isArchived: false, hasNativeCode: true },
    npm: { latestReleaseDate: '2026-10-01T00:00:00.000Z' },
  };
  assert.equal(verdict(entry, NOW), 'NO_NEW_ARCH');
});

test('verdict returns NEW_ARCH_UNKNOWN when hasNativeCode is true and newArchitecture is undefined', () => {
  const entry = {
    npmPkg: 'mystery-native-module',
    github: { isArchived: false, hasNativeCode: true },
    npm: { latestReleaseDate: '2026-10-01T00:00:00.000Z' },
  };
  assert.equal(verdict(entry, NOW), 'NEW_ARCH_UNKNOWN');
});

test('verdict does not flag JS-only libraries for missing newArchitecture field', () => {
  const entry = {
    npmPkg: 'js-only-ui-kit',
    github: { isArchived: false, hasNativeCode: false },
    npm: { latestReleaseDate: '2026-10-01T00:00:00.000Z' },
  };
  assert.equal(verdict(entry, NOW), 'OK');
});

test('verdict returns STALE when latestReleaseDate is older than 18 months', () => {
  const staleEntry = {
    npmPkg: 'react-native-elements',
    newArchitecture: true,
    github: { isArchived: false, hasNativeCode: false },
    npm: { latestReleaseDate: '2024-01-15T00:00:00.000Z' },
  };
  assert.equal(verdict(staleEntry, NOW), 'STALE');

  const recentEntry = {
    npmPkg: 'react-native-reanimated',
    newArchitecture: true,
    github: { isArchived: false, hasNativeCode: true },
    npm: { latestReleaseDate: '2026-06-01T00:00:00.000Z' },
  };
  assert.equal(verdict(recentEntry, NOW), 'OK');
});

test('verdict enforces strict precedence order across overlapping conditions', () => {
  const base = {
    npmPkg: 'everything-wrong',
    github: { isArchived: true, hasNativeCode: true },
    unmaintained: true,
    newArchitecture: false,
    npm: { latestReleaseDate: '2020-01-01T00:00:00.000Z' },
  };

  // 1. ARCHIVED beats UNMAINTAINED, NO_NEW_ARCH, STALE
  assert.equal(verdict(base, NOW), 'ARCHIVED');

  // 2. UNMAINTAINED beats NO_NEW_ARCH and STALE
  const notArchived = { ...base, github: { isArchived: false, hasNativeCode: true } };
  assert.equal(verdict(notArchived, NOW), 'UNMAINTAINED');

  // 3. NO_NEW_ARCH beats STALE
  const maintainedNoNewArch = { ...notArchived, unmaintained: false };
  assert.equal(verdict(maintainedNoNewArch, NOW), 'NO_NEW_ARCH');

  // 4. NEW_ARCH_UNKNOWN beats STALE
  const unknownNewArch = { ...maintainedNoNewArch, newArchitecture: undefined };
  assert.equal(verdict(unknownNewArch, NOW), 'NEW_ARCH_UNKNOWN');

  // 5. STALE beats OK
  const supportedButOld = { ...unknownNewArch, newArchitecture: true };
  assert.equal(verdict(supportedButOld, NOW), 'STALE');

  // 6. OK when recent
  const healthy = {
    ...supportedButOld,
    npm: { latestReleaseDate: '2026-10-01T00:00:00.000Z' },
  };
  assert.equal(verdict(healthy, NOW), 'OK');
});

test('fetchLibrary retries once on HTTP 429 and respects Retry-After (capped at 10s)', async () => {
  const sleeps = [];
  let calls = 0;

  const mockFetch = async () => {
    calls++;
    if (calls === 1) {
      return {
        ok: false,
        status: 429,
        headers: new Map([['Retry-After', '25']]),
        json: async () => ({}),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({
        libraries: [{ npmPkg: 'expo', newArchitecture: true }],
      }),
    };
  };

  const entry = await fetchLibrary('expo', {
    fetchImpl: mockFetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });

  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [10_000]);
  assert.equal(entry?.npmPkg, 'expo');
  assert.equal(parseRetryAfterMs('3'), 3_000);
  assert.equal(parseRetryAfterMs('45'), 10_000);
});

test('fetchLibrary retries once on transient network error', async () => {
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    if (calls === 1) {
      throw new Error('ECONNRESET');
    }
    return {
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({
        libraries: [{ npmPkg: 'react-native-reanimated', newArchitecture: true }],
      }),
    };
  };

  const entry = await fetchLibrary('react-native-reanimated', {
    fetchImpl: mockFetch,
    sleep: async () => {},
  });

  assert.equal(calls, 2);
  assert.equal(entry?.npmPkg, 'react-native-reanimated');
});

test('runWithConcurrency caps concurrent execution and preserves result order', async () => {
  const items = [10, 20, 30, 40, 50, 60];
  let inFlight = 0;
  let maxInFlight = 0;

  const results = await runWithConcurrency(items, 2, async (value, idx) => {
    inFlight++;
    if (inFlight > maxInFlight) {
      maxInFlight = inFlight;
    }
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return `${idx}:${value * 2}`;
  });

  assert.ok(maxInFlight <= 2, `Expected maxInFlight <= 2, got ${maxInFlight}`);
  assert.deepEqual(results, ['0:20', '1:40', '2:60', '3:80', '4:100', '5:120']);
});

test('sortBySeverity orders results from most severe to least severe then alphabetically', () => {
  const items = [
    buildResult('firebase', '^10.3.0', null, { now: NOW }),
    buildResult(
      'react-native-reanimated',
      '~3.3.0',
      {
        npmPkg: 'react-native-reanimated',
        newArchitecture: true,
        github: { hasNativeCode: true, isArchived: false },
        npm: { latestReleaseDate: '2026-09-01T00:00:00.000Z' },
      },
      { now: NOW }
    ),
    buildResult(
      'react-native-snap-carousel',
      '^3.9.1',
      {
        npmPkg: 'react-native-snap-carousel',
        github: { isArchived: true, hasNativeCode: false },
      },
      { now: NOW }
    ),
  ];

  const sorted = sortBySeverity(items);
  assert.deepEqual(
    sorted.map((r) => r.verdict),
    ['ARCHIVED', 'OK', 'NOT_FOUND']
  );
});

test('github.newArchitecture is used when the manual flag is missing; manual flag wins', async () => {
  const { verdict, effectiveNewArchitecture } = await import('../src/check.js');
  const now = '2026-11-11T00:00:00Z';
  const recent = { latestReleaseDate: '2026-10-01T00:00:00Z' };
  const autoTrue = { npmPkg: 'a', github: { hasNativeCode: true, newArchitecture: true }, npm: recent };
  const autoFalse = { npmPkg: 'b', github: { hasNativeCode: true, newArchitecture: false }, npm: recent };
  const manualWins = { npmPkg: 'c', newArchitecture: true, github: { hasNativeCode: true, newArchitecture: false }, npm: recent };
  assert.equal(effectiveNewArchitecture(autoTrue), true);
  assert.equal(verdict(autoTrue, { now }), 'OK');
  assert.equal(verdict(autoFalse, { now }), 'NO_NEW_ARCH');
  assert.equal(verdict(manualWins, { now }), 'OK');
});
