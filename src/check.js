export const DIRECTORY_API_URL = 'https://reactnative.directory/api/libraries';
export const DEFAULT_CONCURRENCY = 5;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const MAX_RETRY_AFTER_SECONDS = 10;
export const STALE_MONTHS = 18;

export const SEVERITY_ORDER = [
  'ARCHIVED',
  'UNMAINTAINED',
  'NO_NEW_ARCH',
  'NEW_ARCH_UNKNOWN',
  'STALE',
  'OK',
  'NOT_FOUND',
];

const SEVERITY_RANK = new Map(SEVERITY_ORDER.map((v, i) => [v, i]));

/**
 * Pick the directory entry whose `npmPkg` matches `pkgName` exactly.
 * Search results from React Native Directory are fuzzy, so substring or
 * related packages must be ignored.
 *
 * @param {Array<object>|{libraries?: Array<object>}|null|undefined} librariesOrPayload
 * @param {string} pkgName
 * @returns {object|null}
 */
export function pickExact(librariesOrPayload, pkgName) {
  if (!pkgName || typeof pkgName !== 'string') {
    return null;
  }
  const list = Array.isArray(librariesOrPayload)
    ? librariesOrPayload
    : Array.isArray(librariesOrPayload?.libraries)
      ? librariesOrPayload.libraries
      : [];

  for (const entry of list) {
    if (entry && typeof entry === 'object' && entry.npmPkg === pkgName) {
      return entry;
    }
  }
  return null;
}

/**
 * Resolve a reference `Date` from a Date instance, ISO string, timestamp,
 * or options object `{ now }`.
 *
 * @param {Date|string|number|{now?: Date|string|number}|undefined} nowOrOptions
 * @returns {Date}
 */
export function resolveNow(nowOrOptions) {
  let raw = nowOrOptions;
  if (
    raw &&
    typeof raw === 'object' &&
    !(raw instanceof Date) &&
    'now' in raw
  ) {
    raw = raw.now;
  }
  if (raw === undefined || raw === null) {
    return new Date();
  }
  const date = raw instanceof Date ? new Date(raw.getTime()) : new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value: ${String(raw)}`);
  }
  return date;
}

/**
 * Compute the upgrade verdict for a directory entry.
 * Precedence (first match wins):
 *   ARCHIVED > UNMAINTAINED > NO_NEW_ARCH > NEW_ARCH_UNKNOWN > STALE > OK
 * Returns NOT_FOUND when entry is null or undefined.
 *
 * @param {object|null|undefined} entry
 * @param {Date|string|number|{now?: Date|string|number}} [nowOrOptions]
 * @returns {'ARCHIVED'|'UNMAINTAINED'|'NO_NEW_ARCH'|'NEW_ARCH_UNKNOWN'|'STALE'|'OK'|'NOT_FOUND'}
 */
export function verdict(entry, nowOrOptions) {
  if (!entry || typeof entry !== 'object') {
    return 'NOT_FOUND';
  }

  const isArchived = Boolean(entry.github?.isArchived === true || entry.archived === true);
  if (isArchived) {
    return 'ARCHIVED';
  }

  if (entry.unmaintained === true) {
    return 'UNMAINTAINED';
  }

  const hasNativeCode = Boolean(
    entry.github?.hasNativeCode === true || entry.hasNativeCode === true
  );

  const newArch = effectiveNewArchitecture(entry);

  if (hasNativeCode && newArch === false) {
    return 'NO_NEW_ARCH';
  }

  if (hasNativeCode && newArch === null) {
    return 'NEW_ARCH_UNKNOWN';
  }

  const latestReleaseDate =
    entry.npm?.latestReleaseDate ?? entry.latestReleaseDate ?? null;

  if (latestReleaseDate) {
    const releaseDate = new Date(latestReleaseDate);
    if (!Number.isNaN(releaseDate.getTime())) {
      const now = resolveNow(nowOrOptions);
      const cutoff = new Date(now.getTime());
      cutoff.setUTCMonth(cutoff.getUTCMonth() - STALE_MONTHS);
      if (releaseDate.getTime() < cutoff.getTime()) {
        return 'STALE';
      }
    }
  }

  return 'OK';
}

/**
 * React Native Directory keeps a manual `newArchitecture` flag on some entries and an
 * automatically detected `github.newArchitecture` on most. The manual flag wins.
 *
 * @param {object} entry
 * @returns {boolean|null}
 */
export function effectiveNewArchitecture(entry) {
  if (!entry) return null;
  if (typeof entry.newArchitecture === 'boolean') return entry.newArchitecture;
  if (typeof entry.github?.newArchitecture === 'boolean') return entry.github.newArchitecture;
  return null;
}

/**
 * Normalize a package check result into the public JSON report item shape.
 *
 * @param {string} name
 * @param {string} range
 * @param {object|null|undefined} entry
 * @param {{now?: Date|string|number}} [options]
 */
export function buildResult(name, range, entry, options = {}) {
  const pkgVerdict = verdict(entry, options);
  if (!entry) {
    return {
      name,
      range,
      verdict: pkgVerdict,
      newArchitecture: null,
      unmaintained: null,
      archived: null,
      hasNativeCode: null,
      latestRelease: null,
      latestReleaseDate: null,
      alternatives: [],
      note: null,
    };
  }

  return {
    name,
    range,
    verdict: pkgVerdict,
    newArchitecture: effectiveNewArchitecture(entry),
    unmaintained: Boolean(entry.unmaintained === true),
    archived: Boolean(entry.github?.isArchived === true || entry.archived === true),
    hasNativeCode: Boolean(
      entry.github?.hasNativeCode === true || entry.hasNativeCode === true
    ),
    latestRelease: entry.npm?.latestRelease ?? entry.latestRelease ?? null,
    latestReleaseDate:
      entry.npm?.latestReleaseDate ?? entry.latestReleaseDate ?? null,
    alternatives: Array.isArray(entry.alternatives) ? [...entry.alternatives] : [],
    note: entry.newArchitectureNote ?? entry.note ?? null,
  };
}

/**
 * Sort package results by severity (most severe first), then alphabetically by name.
 *
 * @param {Array<object>} results
 * @returns {Array<object>}
 */
export function sortBySeverity(results) {
  return [...results].sort((a, b) => {
    const rankA = SEVERITY_RANK.get(a.verdict) ?? SEVERITY_ORDER.length;
    const rankB = SEVERITY_RANK.get(b.verdict) ?? SEVERITY_ORDER.length;
    if (rankA !== rankB) {
      return rankA - rankB;
    }
    return String(a.name).localeCompare(String(b.name));
  });
}

/**
 * Run async tasks over `items` with bounded concurrency, preserving input order.
 *
 * Supports:
 * - `runWithConcurrency(items, concurrency, worker)`
 * - `runWithConcurrency(items, worker, concurrency)`
 * - `runWithConcurrency(taskFunctions, concurrency)`
 *
 * @template T, R
 * @param {Array<T>} items
 * @param {number|((item: T, index: number) => Promise<R>)} [concurrencyOrWorker=5]
 * @param {((item: T, index: number) => Promise<R>)|number} [workerOrConcurrency]
 * @returns {Promise<Array<R>>}
 */
export async function runWithConcurrency(
  items,
  concurrencyOrWorker = DEFAULT_CONCURRENCY,
  workerOrConcurrency
) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }

  let concurrency = DEFAULT_CONCURRENCY;
  let worker;

  if (typeof concurrencyOrWorker === 'function') {
    worker = concurrencyOrWorker;
    if (typeof workerOrConcurrency === 'number') {
      concurrency = workerOrConcurrency;
    }
  } else {
    if (typeof concurrencyOrWorker === 'number') {
      concurrency = concurrencyOrWorker;
    }
    if (typeof workerOrConcurrency === 'function') {
      worker = workerOrConcurrency;
    } else if (typeof items[0] === 'function') {
      worker = (fn, idx) => fn(idx);
    }
  }

  if (typeof worker !== 'function') {
    throw new TypeError('runWithConcurrency requires a worker function');
  }

  const limit = Math.max(1, Math.floor(Number(concurrency) || DEFAULT_CONCURRENCY));
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runner() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current], current);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runner()));
  return results;
}

function readHeader(headers, name) {
  if (!headers) {
    return null;
  }
  if (typeof headers.get === 'function') {
    return headers.get(name) ?? headers.get(name.toLowerCase()) ?? null;
  }
  if (typeof headers === 'object') {
    const lower = name.toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === lower) {
        return v;
      }
    }
  }
  return null;
}

/**
 * Parse Retry-After header value in seconds, clamped to [0, MAX_RETRY_AFTER_SECONDS].
 *
 * @param {unknown} rawValue
 * @param {number} [maxSeconds=10]
 * @returns {number} delay in milliseconds
 */
export function parseRetryAfterMs(rawValue, maxSeconds = MAX_RETRY_AFTER_SECONDS) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return 0;
  }
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 0;
  }
  return Math.min(parsed, maxSeconds) * 1000;
}

function defaultSleep(ms) {
  if (!ms || ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function performFetchLibrary(pkgName, options = {}) {
  const fetchImpl =
    typeof options === 'function'
      ? options
      : options?.fetchImpl ?? options?.fetch ?? globalThis.fetch;

  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchImpl must be a function');
  }

  const timeoutMs =
    typeof options === 'object' && options?.timeoutMs !== undefined
      ? Number(options.timeoutMs)
      : DEFAULT_TIMEOUT_MS;
  const maxRetrySeconds =
    typeof options === 'object' && options?.maxRetrySeconds !== undefined
      ? Number(options.maxRetrySeconds)
      : MAX_RETRY_AFTER_SECONDS;
  const sleep =
    typeof options === 'object' && typeof options?.sleep === 'function'
      ? options.sleep
      : defaultSleep;

  const url = `${DIRECTORY_API_URL}?search=${encodeURIComponent(pkgName)}&limit=10`;
  const maxAttempts = 2; // initial attempt + 1 retry on network error or HTTP 429

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (attempt + 1 < maxAttempts) {
        await sleep(0);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 429) {
      if (attempt + 1 < maxAttempts) {
        const retryAfterRaw = readHeader(response.headers, 'Retry-After');
        const waitMs = parseRetryAfterMs(retryAfterRaw, maxRetrySeconds);
        await sleep(waitMs);
        continue;
      }
      throw new Error(
        `React Native Directory rate limit exceeded (HTTP 429) for "${pkgName}"`
      );
    }

    if (!response.ok) {
      throw new Error(
        `React Native Directory request failed (HTTP ${response.status}) for "${pkgName}"`
      );
    }

    const data = await response.json();
    return pickExact(data, pkgName);
  }

  return null;
}

/**
 * Query the React Native Directory API for a single npm package name and
 * return its exact matching entry (or `null` if not in directory).
 *
 * Can be called either directly as:
 *   `await fetchLibrary('react-native-reanimated', fetchImplOrOptions)`
 * or as a higher-order helper:
 *   `const fetcher = fetchLibrary(fetchImpl); await fetcher('react-native-reanimated')`
 *
 * @param {string|Function} pkgOrFetch
 * @param {Function|{fetchImpl?: Function, timeoutMs?: number, maxRetrySeconds?: number, sleep?: Function}} [optionsOrFetch]
 */
export function fetchLibrary(pkgOrFetch, optionsOrFetch) {
  if (typeof pkgOrFetch === 'function') {
    const boundFetch = pkgOrFetch;
    return (pkgName, extraOptions = {}) =>
      performFetchLibrary(pkgName, { ...extraOptions, fetchImpl: boundFetch });
  }
  return performFetchLibrary(pkgOrFetch, optionsOrFetch);
}

/**
 * Check a map of `{ [packageName]: versionRange }` against React Native Directory.
 *
 * @param {Record<string, string>} dependencies
 * @param {{
 *   concurrency?: number,
 *   fetchImpl?: Function,
 *   now?: Date|string|number,
 *   timeoutMs?: number,
 *   sleep?: Function,
 * }} [options]
 * @returns {Promise<Array<ReturnType<typeof buildResult>>>}
 */
export async function checkDependencies(dependencies, options = {}) {
  const entries = Object.entries(dependencies ?? {});
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;

  const rawResults = await runWithConcurrency(
    entries,
    concurrency,
    async ([name, range]) => {
      const entry = await fetchLibrary(name, options);
      return buildResult(name, String(range), entry, { now: options.now });
    }
  );

  return sortBySeverity(rawResults);
}
