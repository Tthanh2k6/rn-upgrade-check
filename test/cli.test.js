import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'sample-package.json');
const FIXED_NOW = '2026-11-11T00:00:00.000Z';

const MOCK_DIRECTORY_DB = {
  'react-native-snap-carousel': [
    {
      npmPkg: 'react-native-snap-carousel',
      unmaintained: true,
      alternatives: ['react-native-reanimated-carousel', 'react-native-pager-view'],
      github: { isArchived: true, hasNativeCode: false },
      npm: {
        latestRelease: '3.9.1',
        latestReleaseDate: '2020-04-27T00:00:00.000Z',
      },
    },
  ],
  '@react-navigation/material-bottom-tabs': [
    {
      npmPkg: '@react-navigation/material-bottom-tabs',
      unmaintained: true,
      newArchitecture: true,
      alternatives: ['@react-navigation/bottom-tabs'],
      github: { isArchived: false, hasNativeCode: false },
      npm: {
        latestRelease: '6.2.29',
        latestReleaseDate: '2024-08-15T00:00:00.000Z',
      },
    },
  ],
  'expo-av': [
    {
      npmPkg: 'expo-av',
      newArchitecture: false,
      newArchitectureNote: 'Use expo-audio and expo-video for New Architecture.',
      alternatives: ['expo-audio', 'expo-video'],
      github: { isArchived: false, hasNativeCode: true },
      npm: {
        latestRelease: '14.0.7',
        latestReleaseDate: '2026-06-12T00:00:00.000Z',
      },
    },
  ],
  'react-native-elements': [
    {
      npmPkg: 'react-native-elements',
      newArchitecture: true,
      alternatives: [],
      github: { isArchived: false, hasNativeCode: false },
      npm: {
        latestRelease: '3.4.3',
        latestReleaseDate: '2024-01-10T00:00:00.000Z',
      },
    },
  ],
  expo: [
    {
      npmPkg: 'expo',
      newArchitecture: true,
      alternatives: [],
      github: { isArchived: false, hasNativeCode: true },
      npm: {
        latestRelease: '52.0.0',
        latestReleaseDate: '2026-09-15T00:00:00.000Z',
      },
    },
  ],
  'react-native-reanimated': [
    {
      npmPkg: 'react-native-reanimated-carousel',
      newArchitecture: true,
    },
    {
      npmPkg: 'react-native-reanimated',
      newArchitecture: true,
      alternatives: [],
      github: { isArchived: false, hasNativeCode: true },
      npm: {
        latestRelease: '3.16.1',
        latestReleaseDate: '2026-10-02T00:00:00.000Z',
      },
    },
  ],
  firebase: [
    // Only fuzzy matches exist in directory; exact package `firebase` is not an RN library
    { npmPkg: '@react-native-firebase/app', newArchitecture: true },
  ],
  'react-native': [],
};

function createMockFetch(overrides = {}) {
  const db = { ...MOCK_DIRECTORY_DB, ...overrides };
  return async (url) => {
    const parsed = new URL(url);
    const search = parsed.searchParams.get('search') ?? '';
    const libraries = db[search] ?? [];
    return {
      ok: true,
      status: 200,
      headers: new Map(),
      json: async () => ({ libraries, total: libraries.length }),
    };
  };
}

function createBuffers() {
  let out = '';
  let err = '';
  return {
    stdout: {
      isTTY: false,
      write(chunk) {
        out += String(chunk);
      },
    },
    stderr: {
      write(chunk) {
        err += String(chunk);
      },
    },
    getStdout: () => out,
    getStderr: () => err,
  };
}

test('CLI --json outputs expected schema and severity ordering for sample fixture', async () => {
  const io = createBuffers();
  const code = await runCli([FIXTURE_PATH, '--json', '--now', FIXED_NOW], {
    fetchImpl: createMockFetch(),
    stdout: io.stdout,
    stderr: io.stderr,
  });

  assert.equal(code, 0);
  assert.equal(io.getStderr(), '');

  const parsed = JSON.parse(io.getStdout());
  assert.equal(parsed.length, 8);

  const expectedKeys = [
    'name',
    'range',
    'verdict',
    'newArchitecture',
    'unmaintained',
    'archived',
    'hasNativeCode',
    'latestRelease',
    'latestReleaseDate',
    'alternatives',
    'note',
  ];

  for (const item of parsed) {
    assert.deepEqual(Object.keys(item), expectedKeys);
  }

  assert.deepEqual(
    parsed.map((item) => `${item.name}:${item.verdict}`),
    [
      'react-native-snap-carousel:ARCHIVED',
      '@react-navigation/material-bottom-tabs:UNMAINTAINED',
      'expo-av:NO_NEW_ARCH',
      'react-native-elements:STALE',
      'expo:OK',
      'react-native-reanimated:OK',
      'firebase:NOT_FOUND',
      'react-native:NOT_FOUND',
    ]
  );

  const expoAv = parsed.find((item) => item.name === 'expo-av');
  assert.equal(expoAv.note, 'Use expo-audio and expo-video for New Architecture.');
  assert.deepEqual(expoAv.alternatives, ['expo-audio', 'expo-video']);
});

test('CLI --fail-on exits 1 when any matching verdict is found and 0 otherwise', async () => {
  const io1 = createBuffers();
  const code1 = await runCli(
    [
      FIXTURE_PATH,
      '--fail-on',
      'archived,unmaintained,no-new-arch,stale',
      '--now',
      FIXED_NOW,
    ],
    {
      fetchImpl: createMockFetch(),
      stdout: io1.stdout,
      stderr: io1.stderr,
    }
  );
  assert.equal(code1, 1);

  const io2 = createBuffers();
  const code2 = await runCli(
    [FIXTURE_PATH, '--fail-on', 'new-arch-unknown', '--now', FIXED_NOW],
    {
      fetchImpl: createMockFetch(),
      stdout: io2.stdout,
      stderr: io2.stderr,
    }
  );
  assert.equal(code2, 0);
});

test('CLI --include-dev checks devDependencies in addition to dependencies', async () => {
  const io = createBuffers();
  const code = await runCli(
    [FIXTURE_PATH, '--include-dev', '--json', '--now', FIXED_NOW],
    {
      fetchImpl: createMockFetch(),
      stdout: io.stdout,
      stderr: io.stderr,
    }
  );

  assert.equal(code, 0);
  const parsed = JSON.parse(io.getStdout());
  assert.equal(parsed.length, 10);
  const names = parsed.map((p) => p.name);
  assert.ok(names.includes('typescript'));
  assert.ok(names.includes('@babel/core'));
});

test('CLI exits with code 2 when package.json does not exist or is unreadable', async () => {
  const io = createBuffers();
  const missingPath = path.join(__dirname, 'fixtures', 'does-not-exist.json');
  const code = await runCli([missingPath], {
    fetchImpl: createMockFetch(),
    stdout: io.stdout,
    stderr: io.stderr,
  });

  assert.equal(code, 2);
  assert.match(io.getStderr(), /Unable to read package\.json/);
});

test('CLI exits with code 2 on invalid flags or arguments', async () => {
  const ioUnknown = createBuffers();
  const codeUnknown = await runCli(['--unknown-flag'], {
    fetchImpl: createMockFetch(),
    stdout: ioUnknown.stdout,
    stderr: ioUnknown.stderr,
  });
  assert.equal(codeUnknown, 2);

  const ioBadFailOn = createBuffers();
  const codeBadFailOn = await runCli([FIXTURE_PATH, '--fail-on', 'invalid-verdict'], {
    fetchImpl: createMockFetch(),
    stdout: ioBadFailOn.stdout,
    stderr: ioBadFailOn.stderr,
  });
  assert.equal(codeBadFailOn, 2);

  const ioBadConcurrency = createBuffers();
  const codeBadConcurrency = await runCli([FIXTURE_PATH, '--concurrency', '0'], {
    fetchImpl: createMockFetch(),
    stdout: ioBadConcurrency.stdout,
    stderr: ioBadConcurrency.stderr,
  });
  assert.equal(codeBadConcurrency, 2);
});

test('CLI --now flag deterministically controls STALE evaluation', async () => {
  // With --now set to early 2025, react-native-elements (released 2024-01-10) is < 18 months old => OK
  const io = createBuffers();
  const code = await runCli(
    [FIXTURE_PATH, '--json', '--now', '2025-03-01T00:00:00.000Z'],
    {
      fetchImpl: createMockFetch(),
      stdout: io.stdout,
      stderr: io.stderr,
    }
  );

  assert.equal(code, 0);
  const parsed = JSON.parse(io.getStdout());
  const rne = parsed.find((item) => item.name === 'react-native-elements');
  assert.equal(rne?.verdict, 'OK');
});

test('CLI text output renders aligned table, summary line, and respects NO_COLOR', async () => {
  const io = createBuffers();
  const code = await runCli([FIXTURE_PATH, '--now', FIXED_NOW], {
    fetchImpl: createMockFetch(),
    stdout: io.stdout,
    stderr: io.stderr,
    isTTY: true,
    env: { NO_COLOR: '1' },
  });

  assert.equal(code, 0);
  const output = io.getStdout();
  // Must not contain ANSI escape sequences when NO_COLOR is set
  assert.equal(output.includes('\x1b['), false);
  assert.match(output, /Package\s+\|\s+Installed Range\s+\|\s+Verdict/);
  assert.match(
    output,
    /Summary: 8 packages \(1 ARCHIVED, 1 UNMAINTAINED, 1 NO_NEW_ARCH, 0 NEW_ARCH_UNKNOWN, 1 STALE, 2 OK, 2 NOT_FOUND\)/
  );
});
