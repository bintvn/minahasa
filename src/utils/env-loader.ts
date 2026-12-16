import fs from 'node:fs';
import path from 'node:path';

export interface EnvLoaderOptions {
  /**
   * Consumer project root directory.
   * @default process.cwd()
   */
  cwd?: string | undefined;
  /**
   * Target environment.
   * @default process.env.NODE_ENV ?? 'development'
   */
  nodeEnv?: string | undefined;
  /**
   * When true, overrides variables already set in process.env.
   * @default false
   */
  override?: boolean | undefined;
}

export interface EnvLoaderResult {
  /**
   * Active environment used during loading
   */
  nodeEnv: string;
  /**
   * List of .env files found and loaded (in priority order)
   */
  loadedFiles: string[];
  /**
   * Final key-value pairs applied to process.env
   */
  parsed: Record<string, string>;
}

interface RawEnvEntry {
  raw: string;
  expandable: boolean;
}

/**
 * Loads .env files from the consumer project root.
 */
export function envLoader(options?: EnvLoaderOptions): EnvLoaderResult {
  const cwd = options?.cwd ?? process.cwd();
  const nodeEnv = options?.nodeEnv ?? process.env['NODE_ENV'] ?? 'development';
  const override = options?.override ?? false;

  const candidateFiles = [
    `.env.${nodeEnv}.local`,
    ...(nodeEnv !== 'test' ? ['.env.local'] : []),
    `.env.${nodeEnv}`,
    '.env',
  ];

  const initialEnvKeys = new Set(Object.keys(process.env));
  const rawEntries = new Map<string, RawEnvEntry>();
  const loadedFiles: string[] = [];

  for (const fileName of candidateFiles) {
    const filePath = path.resolve(cwd, fileName);

    if (!isRegularFile(filePath)) {
      continue;
    }

    const content = fs.readFileSync(filePath, 'utf8');
    const entries = parseEnvContent(content);

    for (const [key, entry] of entries) {
      // Skip if already defined by a higher-priority file
      if (rawEntries.has(key)) {
        continue;
      }

      // Skip if already defined in the initial process.env and override is false
      if (!override && initialEnvKeys.has(key)) {
        continue;
      }

      rawEntries.set(key, entry);
    }

    loadedFiles.push(fileName);
  }

  const parsed: Record<string, string> = {};
  const resolvedCache = new Map<string, string>();

  for (const [key] of rawEntries) {
    const value = resolveEntry(key, rawEntries, resolvedCache, new Set<string>());
    process.env[key] = value;
    parsed[key] = value;
  }

  return {
    nodeEnv,
    loadedFiles,
    parsed,
  };
}

function isRegularFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * Standard parser supporting comments, export prefixes, multiline quotes,
 * and single-quote (non-expandable) vs double-quote/backtick/unquoted handling.
 */
function parseEnvContent(content: string): Map<string, RawEnvEntry> {
  const result = new Map<string, RawEnvEntry>();
  const text = content.replace(/\r\n?/g, '\n');
  const len = text.length;
  let i = 0;

  while (i < len) {
    while (i < len && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n')) {
      i++;
    }

    if (i >= len) break;
    if (text[i] === '#') {
      while (i < len && text[i] !== '\n') i++;
      continue;
    }

    const keyStart = i;

    while (i < len && text[i] !== '=' && text[i] !== '\n') {
      i++;
    }

    if (i >= len || text[i] === '\n') {
      i++;

      continue;
    }

    let key = text.slice(keyStart, i).trim();

    if (key.startsWith('export ')) key = key.slice(7).trim();

    i++;

    while (i < len && (text[i] === ' ' || text[i] === '\t')) {
      i++;
    }

    if (!key) {
      while (i < len && text[i] !== '\n') i++;

      continue;
    }

    const quote = text[i];

    if (quote === '"' || quote === "'" || quote === '`') {
      i++;
      let value = '';

      while (i < len) {
        const ch = text[i];

        if (quote !== "'" && ch === '\\' && i + 1 < len) {
          const next = text[i + 1];
          if (next === 'n') value += '\n';
          else if (next === 'r') value += '\r';
          else if (next === 't') value += '\t';
          else if (next === '$')
            value += '\\$'; // Preserve escaped '$' for the expansion phase
          else value += next ?? '';
          i += 2;

          continue;
        }

        if (ch === quote) {
          i++;
          break;
        }

        value += ch ?? '';
        i++;
      }

      while (i < len && text[i] !== '\n') i++;

      result.set(key, {
        raw: value,
        expandable: quote !== "'",
      });
    } else {
      const valStart = i;

      while (i < len && text[i] !== '\n') {
        if (text[i] === '#' && i > valStart && (text[i - 1] === ' ' || text[i - 1] === '\t')) break;

        i++;
      }

      const raw = text.slice(valStart, i).trim();

      while (i < len && text[i] !== '\n') i++;

      result.set(key, {
        raw,
        expandable: true,
      });
    }
  }

  return result;
}

/**
 * Recursively expands variables ($VAR and ${VAR:-default}) with circular reference protection.
 */
function resolveEntry(
  key: string,
  rawEntries: Map<string, RawEnvEntry>,
  cache: Map<string, string>,
  visiting: Set<string>,
): string {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  const entry = rawEntries.get(key);

  if (!entry) return process.env[key] ?? '';

  if (!entry.expandable) {
    cache.set(key, entry.raw);

    return entry.raw;
  }

  if (visiting.has(key)) return '';

  visiting.add(key);

  const expanded = entry.raw
    .replace(
      /(?<!\\)\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-(.*?))?\}|(?<!\\)\$([A-Za-z_][A-Za-z0-9_]*)/g,
      (
        _match,
        bracedName: string | undefined,
        fallback: string | undefined,
        plainName: string | undefined,
      ) => {
        const refName = bracedName ?? plainName;

        if (!refName) return '';

        const resolvedRef = rawEntries.has(refName)
          ? resolveEntry(refName, rawEntries, cache, visiting)
          : (process.env[refName] ?? '');

        if (resolvedRef === '' && fallback !== undefined) return fallback;

        return resolvedRef;
      },
    )
    .replace(/\\\$/g, '$');

  visiting.delete(key);
  cache.set(key, expanded);

  return expanded;
}
