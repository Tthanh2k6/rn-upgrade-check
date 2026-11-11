import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_CONCURRENCY,
  SEVERITY_ORDER,
  checkDependencies,
  resolveNow,
} from './check.js';

const VALID_VERDICTS = new Set(SEVERITY_ORDER);

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
};

function colorForVerdict(verdictName) {
  switch (verdictName) {
    case 'ARCHIVED':
    case 'UNMAINTAINED':
    case 'NO_NEW_ARCH':
      return ANSI.red;
    case 'NEW_ARCH_UNKNOWN':
    case 'STALE':
      return ANSI.yellow;
    case 'OK':
      return ANSI.green;
    case 'NOT_FOUND':
      return ANSI.dim;
    default:
      return '';
  }
}

/**
 * Determine whether ANSI colors should be emitted.
 * Disabled when not a TTY or when NO_COLOR is set in the environment.
 *
 * @param {{isTTY?: boolean, env?: Record<string, string|undefined>}} [options]
 * @returns {boolean}
 */
export function shouldUseColor({ isTTY = false, env = process.env } = {}) {
  if (env && 'NO_COLOR' in env && env.NO_COLOR !== undefined && env.NO_COLOR !== '') {
    return false;
  }
  return Boolean(isTTY);
}

/**
 * Parse comma-separated `--fail-on` list into normalized uppercase verdict names.
 *
 * @param {string} rawList
 * @returns {Set<string>}
 */
export function parseFailOnList(rawList) {
  if (typeof rawList !== 'string' || rawList.trim() === '') {
    throw new Error('--fail-on requires a comma-separated list of verdicts');
  }
  const items = rawList
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (items.length === 0) {
    throw new Error('--fail-on requires at least one verdict');
  }

  const normalized = new Set();
  for (const item of items) {
    const token = item.toUpperCase().replace(/-/g, '_');
    if (!VALID_VERDICTS.has(token)) {
      throw new Error(
        `Unknown verdict "${item}" in --fail-on. Valid values: archived, unmaintained, no-new-arch, new-arch-unknown, stale, ok, not-found`
      );
    }
    normalized.add(token);
  }
  return normalized;
}

/**
 * Parse CLI arguments.
 *
 * @param {Array<string>} argv
 */
export function parseArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  let pkgPath = null;
  let json = false;
  let includeDev = false;
  let concurrency = DEFAULT_CONCURRENCY;
  let failOn = new Set();
  let now;
  let help = false;
  let version = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      help = true;
      continue;
    }

    if (arg === '--version' || arg === '-v') {
      version = true;
      continue;
    }

    if (arg === '--json') {
      json = true;
      continue;
    }

    if (arg === '--include-dev') {
      includeDev = true;
      continue;
    }

    if (arg === '--fail-on' || arg.startsWith('--fail-on=')) {
      const value = arg.includes('=') ? arg.slice('--fail-on='.length) : args[++i];
      if (value === undefined || value.startsWith('-')) {
        throw new Error('Missing value for --fail-on');
      }
      const parsed = parseFailOnList(value);
      for (const v of parsed) {
        failOn.add(v);
      }
      continue;
    }

    if (arg === '--concurrency' || arg.startsWith('--concurrency=')) {
      const value = arg.includes('=')
        ? arg.slice('--concurrency='.length)
        : args[++i];
      if (value === undefined || value === '') {
        throw new Error('Missing value for --concurrency');
      }
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`Invalid --concurrency value "${value}": must be a positive integer`);
      }
      concurrency = parsed;
      continue;
    }

    if (arg === '--now' || arg.startsWith('--now=')) {
      const value = arg.includes('=') ? arg.slice('--now='.length) : args[++i];
      if (!value) {
        throw new Error('Missing value for --now');
      }
      now = resolveNow(value);
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    }

    if (pkgPath !== null) {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
    pkgPath = arg;
  }

  return {
    pkgPath: pkgPath ?? './package.json',
    json,
    includeDev,
    concurrency,
    failOn,
    now,
    help,
    version,
  };
}

/**
 * Format results as an aligned text table followed by a one-line summary of counts.
 *
 * @param {Array<object>} results
 * @param {{useColor?: boolean}} [options]
 * @returns {string}
 */
export function formatTable(results, { useColor = false } = {}) {
  const headers = [
    'Package',
    'Installed Range',
    'Verdict',
    'Last Release',
    'Alternatives',
  ];

  const rows = results.map((item) => {
    const releaseDate = item.latestReleaseDate
      ? String(item.latestReleaseDate).slice(0, 10)
      : '-';
    const alternatives =
      Array.isArray(item.alternatives) && item.alternatives.length > 0
        ? item.alternatives.join(', ')
        : '-';
    return [
      String(item.name),
      shortRange(String(item.range)),
      String(item.verdict),
      releaseDate,
      alternatives,
    ];
  });

  const widths = headers.map((header, colIdx) => {
    let max = header.length;
    for (const row of rows) {
      if (row[colIdx].length > max) {
        max = row[colIdx].length;
      }
    }
    return max;
  });

  const headerLine = headers
    .map((h, i) => {
      const padded = h.padEnd(widths[i]);
      return useColor ? `${ANSI.bold}${padded}${ANSI.reset}` : padded;
    })
    .join(' | ');

  const dividerLine = widths.map((w) => '-'.repeat(w)).join('-+-');

  const bodyLines = rows.map((row) =>
    row
      .map((cell, colIdx) => {
        const padded = cell.padEnd(widths[colIdx]);
        if (colIdx === 2 && useColor) {
          const color = colorForVerdict(cell);
          return color ? `${color}${padded}${ANSI.reset}` : padded;
        }
        return padded;
      })
      .join(' | ')
  );

  const counts = new Map(SEVERITY_ORDER.map((v) => [v, 0]));
  for (const item of results) {
    counts.set(item.verdict, (counts.get(item.verdict) ?? 0) + 1);
  }

  const countParts = SEVERITY_ORDER.map((v) => `${counts.get(v) ?? 0} ${v}`);
  const summaryLine = `Summary: ${results.length} packages (${countParts.join(', ')})`;

  const lines = [headerLine, dividerLine, ...bodyLines, '', summaryLine];
  return `${lines.join('\n')}\n`;
}

export function getHelpText() {
  return `Usage: rn-upgrade-check [path-to-package.json] [options]

Options:
  --json               Output JSON array of package check results
  --fail-on <list>     Comma-separated verdicts that trigger exit code 1
                       (archived,unmaintained,no-new-arch,new-arch-unknown,stale,not-found)
  --include-dev        Also check devDependencies in addition to dependencies
  --concurrency <N>    Max concurrent API requests (default: 5)
  -h, --help           Show this help message
  -v, --version        Show version number
`;
}

async function readPackageJson(targetPath, cwd = process.cwd()) {
  const resolved = path.resolve(cwd, targetPath);
  let fileToRead = resolved;
  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      fileToRead = path.join(resolved, 'package.json');
    }
  } catch {
    // Let readFile surface the underlying error below.
  }

  let raw;
  try {
    raw = await fs.readFile(fileToRead, 'utf8');
  } catch (err) {
    throw new Error(`Unable to read package.json at "${targetPath}": ${err.message}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in "${targetPath}": ${err.message}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid package.json structure in "${targetPath}"`);
  }

  return parsed;
}

/**
 * Execute the CLI and return the process exit code (0, 1, or 2).
 *
 * @param {Array<string>} argv
 * @param {{
 *   fetchImpl?: Function,
 *   stdout?: { write: (s: string) => unknown, isTTY?: boolean },
 *   stderr?: { write: (s: string) => unknown },
 *   env?: Record<string, string|undefined>,
 *   cwd?: string,
 *   isTTY?: boolean,
 *   sleep?: Function,
 *   timeoutMs?: number,
 * }} [options]
 * @returns {Promise<number>}
 */
export async function runCli(argv = process.argv.slice(2), options = {}) {
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const isTTY =
    options.isTTY !== undefined ? Boolean(options.isTTY) : Boolean(stdout?.isTTY);

  let parsedArgs;
  try {
    parsedArgs = parseArgs(argv);
  } catch (err) {
    stderr.write(`Error: ${err.message}\n`);
    return 2;
  }

  if (parsedArgs.help) {
    stdout.write(getHelpText());
    return 0;
  }

  if (parsedArgs.version) {
    stdout.write('0.1.0\n');
    return 0;
  }

  let pkgJson;
  try {
    pkgJson = await readPackageJson(parsedArgs.pkgPath, cwd);
  } catch (err) {
    stderr.write(`Error: ${err.message}\n`);
    return 2;
  }

  const combinedDeps = {
    ...(pkgJson.dependencies && typeof pkgJson.dependencies === 'object'
      ? pkgJson.dependencies
      : {}),
    ...(parsedArgs.includeDev &&
    pkgJson.devDependencies &&
    typeof pkgJson.devDependencies === 'object'
      ? pkgJson.devDependencies
      : {}),
  };

  let results;
  try {
    results = await checkDependencies(combinedDeps, {
      concurrency: parsedArgs.concurrency,
      fetchImpl: options.fetchImpl,
      now: parsedArgs.now,
      sleep: options.sleep,
      timeoutMs: options.timeoutMs,
    });
  } catch (err) {
    stderr.write(`Error: ${err.message}\n`);
    return 1;
  }

  if (parsedArgs.json) {
    stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  } else {
    const useColor = shouldUseColor({ isTTY, env });
    stdout.write(formatTable(results, { useColor }));
  }

  if (parsedArgs.failOn.size > 0) {
    const hasFailingVerdict = results.some((item) =>
      parsedArgs.failOn.has(item.verdict)
    );
    if (hasFailingVerdict) {
      return 1;
    }
  }

  return 0;
}

/** Keep git/URL ranges from blowing up the table width (full value stays in --json). */
function shortRange(range) {
  return range.length > 24 ? `${range.slice(0, 21)}...` : range;
}
