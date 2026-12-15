import { existsSync, readFileSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import * as nodeModule from 'node:module';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VirtualHost } from '../../vhost.js';
import { MinahasaError } from '../../errors.js';
import { compileDevTypeScript } from './compile-dev-typescript.js';

const CANDIDATE_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'];
const TS_EXTENSIONS = new Set(['.ts', '.mts', '.cts', '.tsx']);
const KNOWN_MODULE_EXTENSIONS = new Set([
  '.ts',
  '.mts',
  '.cts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.json',
  '.node',
]);
const TS_FIRST_CANDIDATES = [
  '.ts',
  '.mts',
  '.cts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.mts',
  '/index.cts',
  '/index.tsx',
  '/index.js',
  '/index.mjs',
  '/index.cjs',
];
const JS_FIRST_CANDIDATES = [
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.mts',
  '.cts',
  '/index.js',
  '/index.mjs',
  '/index.cjs',
  '/index.ts',
  '/index.mts',
  '/index.cts',
];
const JS_TO_TS_EXT_MAP: Record<string, string> = {
  '.js': '.ts',
  '.jsx': '.tsx',
  '.mjs': '.mts',
  '.cjs': '.cts',
};

const TS_HOOKS_SYMBOL = Symbol.for('minahasa.ts-hooks.registered');
const CACHE_BUST_PARAM = '__minahasa_v';
const activeCompilations = new Map<string, ReadonlyMap<string, string> | undefined>();
const latestCompilations = new Map<string, ReadonlyMap<string, string>>();

function getCompiledSource(url: string): string | undefined {
  const parsed = new URL(url);
  const version = parsed.searchParams.get(CACHE_BUST_PARAM);
  if (!version) return undefined;
  parsed.search = '';
  const entry = version.slice(version.indexOf(':') + 1);
  const sources = activeCompilations.has(version)
    ? activeCompilations.get(version)
    : latestCompilations.get(entry);
  return sources?.get(parsed.href);
}

interface ResolveContext {
  parentURL?: string | undefined;
  conditions: string[];
}

interface ResolveResult {
  url: string;
  format?: string | undefined;
  shortCircuit?: boolean | undefined;
}

interface LoadContext {
  format?: string | null | undefined;
  conditions: string[];
  importAttributes: Record<string, string>;
}

interface LoadResult {
  format: string;
  source?: string | ArrayBuffer | ArrayBufferView | undefined;
  shortCircuit?: boolean | undefined;
}

interface NodeModuleWithHooks {
  registerHooks?: (hooks: {
    resolve?: (
      specifier: string,
      context: ResolveContext,
      nextResolve: (specifier: string, context?: ResolveContext) => ResolveResult,
    ) => ResolveResult;
    load?: (
      url: string,
      context: LoadContext,
      nextLoad: (url: string, context?: LoadContext) => LoadResult,
    ) => LoadResult;
  }) => unknown;
  stripTypeScriptTypes?: (
    code: string,
    options?: {
      mode?: 'strip' | 'transform' | undefined;
      sourceMap?: boolean | undefined;
      sourceUrl?: string | undefined;
    },
  ) => string;
}

/**
 * Menggunakan `new Function` agar `tsc` (saat build framework ke target CommonJS)
 * tidak mengubah `import()` menjadi `require()`, sehingga `file://` URL dan
 * top-level `await` pada entry point consumer tetap berjalan normal.
 */
const nativeImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<Record<string, unknown>>;

const cjsRequire = nodeModule.createRequire(pathToFileURL(resolve(process.cwd(), 'noop.js')).href);

function normalizeForCompare(targetPath: string): string {
  const resolved = resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Menghapus cache CommonJS (`require.cache`) untuk seluruh file di dalam
 * direktori consumer (mengabaikan `node_modules`) agar reload watcher selalu fresh.
 */
function clearConsumerRequireCache(entryFilePath: string): void {
  const rootDir = normalizeForCompare(dirname(entryFilePath));
  const rootPrefix = rootDir.endsWith(sep) ? rootDir : `${rootDir}${sep}`;
  const nodeModulesSegment = `${sep}node_modules${sep}`;

  for (const cachedKey of Object.keys(cjsRequire.cache)) {
    const normalizedKey = normalizeForCompare(cachedKey);
    if (
      (normalizedKey === rootDir || normalizedKey.startsWith(rootPrefix)) &&
      !normalizedKey.includes(nodeModulesSegment)
    ) {
      delete cjsRequire.cache[cachedKey];
    }
  }
}

/**
 * Menyebarkan query versi ke seluruh import lokal consumer agar modul ESM/TS
 * ikut dimuat ulang saat watcher berjalan, tanpa menduplikasi `node_modules`.
 */
function attachCacheBustVersion(result: ResolveResult, version: string | null): ResolveResult {
  if (!version || !result.url.startsWith('file:') || result.url.includes('/node_modules/')) {
    return result;
  }

  const parsedUrl = new URL(result.url);
  if (parsedUrl.searchParams.get(CACHE_BUST_PARAM) === version) {
    return result;
  }

  parsedUrl.searchParams.set(CACHE_BUST_PARAM, version);
  return {
    ...result,
    url: parsedUrl.href,
  };
}

function getExtensionlessCandidates(parentURL: string): readonly string[] {
  try {
    const parentExt = extname(fileURLToPath(parentURL)).toLowerCase();
    return TS_EXTENSIONS.has(parentExt) ? TS_FIRST_CANDIDATES : JS_FIRST_CANDIDATES;
  } catch {
    return TS_FIRST_CANDIDATES;
  }
}

function decodeLoadedSource(
  source: string | ArrayBuffer | ArrayBufferView | undefined,
  url: string,
): string {
  if (typeof source === 'string') {
    return source;
  }

  if (source instanceof ArrayBuffer) {
    return Buffer.from(source).toString('utf8');
  }

  if (ArrayBuffer.isView(source)) {
    return Buffer.from(source.buffer, source.byteOffset, source.byteLength).toString('utf8');
  }

  return readFileSync(fileURLToPath(url), 'utf8');
}

function detectTransformedTsFormat(
  filePath: string,
  originalFormat: string,
  transformedSource: string,
): 'module' | 'commonjs' {
  if (originalFormat === 'module-typescript') {
    return 'module';
  }

  const ext = extname(filePath).toLowerCase();
  if (ext === '.mts') return 'module';
  if (ext === '.cts') return 'commonjs';

  if (/^\s*(?:import\s+[\w*{'"`]|export\s+)/m.test(transformedSource)) {
    return 'module';
  }

  return 'commonjs';
}

/**
 * Mendaftarkan hook bawaan `node:module` (sekali per proses via global symbol) untuk:
 * 1. Resolve import/require relatif `.js` -> `.ts`, extensionless, maupun directory import (`/index.*`),
 *    termasuk nama folder/file yang mengandung titik (seperti domain devtunnels).
 * 2. Menyebarkan query cache-bust ke seluruh import lokal consumer.
 * 3. Transformasi TypeScript (`mode: 'transform'`) untuk parameter property / `enum`.
 */
function ensureTsHooks(): void {
  const globalStore = globalThis as Record<symbol, boolean | undefined>;
  if (globalStore[TS_HOOKS_SYMBOL]) return;
  globalStore[TS_HOOKS_SYMBOL] = true;

  const mod = nodeModule as NodeModuleWithHooks;
  if (typeof mod.registerHooks !== 'function') {
    return;
  }

  mod.registerHooks({
    resolve(specifier, context, nextResolve) {
      let version: string | null = null;
      const parentURL = context.parentURL;

      if (parentURL && parentURL.startsWith('file:')) {
        try {
          version = new URL(parentURL).searchParams.get(CACHE_BUST_PARAM);
        } catch {
          version = null;
        }
      }

      try {
        return attachCacheBustVersion(nextResolve(specifier, context), version);
      } catch (error: unknown) {
        const err = error as { code?: string };

        if (
          (err?.code === 'ERR_MODULE_NOT_FOUND' ||
            err?.code === 'MODULE_NOT_FOUND' ||
            err?.code === 'ERR_UNSUPPORTED_DIR_IMPORT') &&
          parentURL &&
          parentURL.startsWith('file:') &&
          !parentURL.includes('/node_modules/') &&
          (specifier.startsWith('./') || specifier.startsWith('../'))
        ) {
          const [rawSpecifierPath = specifier] = specifier.split('?');
          const ext = extname(rawSpecifierPath).toLowerCase();
          const mappedTsExt = JS_TO_TS_EXT_MAP[ext];

          if (mappedTsExt) {
            const tsSpecifier = `${rawSpecifierPath.slice(0, -ext.length)}${mappedTsExt}`;
            try {
              return attachCacheBustVersion(nextResolve(tsSpecifier, context), version);
            } catch {
              // Lanjut lempar error asli jika file .ts tidak ditemukan
            }
          } else if (!KNOWN_MODULE_EXTENSIONS.has(ext)) {
            const normalizedBase =
              rawSpecifierPath === '.' || rawSpecifierPath === '..'
                ? rawSpecifierPath
                : rawSpecifierPath.replace(/\/+$/, '');
            const candidates = getExtensionlessCandidates(parentURL);

            for (const suffix of candidates) {
              try {
                return attachCacheBustVersion(
                  nextResolve(`${normalizedBase}${suffix}`, context),
                  version,
                );
              } catch {
                // Coba kandidat berikutnya
              }
            }
          }
        }

        throw error;
      }
    },

    load(url, context, nextLoad) {
      const loaded = nextLoad(url, context);

      if (!url.startsWith('file:') || url.includes('/node_modules/')) {
        return loaded;
      }

      if (loaded.format === 'module-typescript' || loaded.format === 'commonjs-typescript') {
        const compiled = getCompiledSource(url);
        if (compiled !== undefined) {
          return {
            format: loaded.format === 'module-typescript' ? 'module' : 'commonjs',
            source: compiled,
            shortCircuit: true,
          };
        }
        if (typeof mod.stripTypeScriptTypes !== 'function') return loaded;
        const filePath = fileURLToPath(url);
        const source = decodeLoadedSource(loaded.source, url);
        const transformed = mod.stripTypeScriptTypes(source, {
          mode: 'transform',
          sourceMap: true,
          sourceUrl: url,
        });

        return {
          format: detectTransformedTsFormat(filePath, loaded.format, transformed),
          source: transformed,
          shortCircuit: true,
        };
      }

      if (loaded.format === 'commonjs') {
        const source = decodeLoadedSource(loaded.source, url);
        if (
          /^\s*(?:import\s+[\w*{'"`]|export\s+)/m.test(source) &&
          !/\b(?:module\.exports|exports\.)\b/.test(source)
        ) {
          const hasRequireCall = /\brequire\s*\(/.test(source);
          const moduleSource = hasRequireCall
            ? `import { createRequire as __minahasaCreateRequire } from 'node:module';\nconst require = __minahasaCreateRequire(import.meta.url);\n${source}`
            : source;

          return {
            format: 'module',
            source: moduleSource,
            shortCircuit: true,
          };
        }
      }

      return loaded;
    },
  });
}

/**
 * Mencari path file valid meskipun entryPointPath ditulis tanpa ekstensi.
 */
function resolveEntryFile(entryPointPath: string): string | undefined {
  const absolutePath = resolve(entryPointPath);

  if (existsSync(absolutePath) && statSync(absolutePath).isFile()) return absolutePath;

  for (const ext of CANDIDATE_EXTENSIONS) {
    const withExt = `${absolutePath}${ext}`;
    if (existsSync(withExt) && statSync(withExt).isFile()) {
      return withExt;
    }
  }

  return undefined;
}

/**
 * Mengecek apakah value adalah plain object (`{ ... }`), bukan class instance
 * seperti `VirtualHost` maupun array.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === null || proto === Object.prototype) {
    return true;
  }

  return (
    typeof proto === 'object' &&
    (proto as { constructor?: { name?: string } }).constructor?.name === 'Object'
  );
}

/**
 * Mengecek apakah value merupakan instance VirtualHost.
 * Menyertakan fallback constructor name + duck-typing properti `router`
 * untuk mencegah dual-package hazard (CJS vs ESM).
 */
function isVirtualHostInstance(value: unknown): value is VirtualHost {
  if (!value || typeof value !== 'object') {
    return false;
  }

  if (value instanceof VirtualHost) {
    return true;
  }

  const candidate = value as Partial<VirtualHost>;
  return (
    value.constructor?.name === VirtualHost.name &&
    typeof candidate.router === 'object' &&
    candidate.router !== null
  );
}

/**
 * Memvalidasi bahwa kandidat adalah non-empty plain object yang seluruh
 * nilai propertinya merupakan instance `VirtualHost`.
 */
function extractVirtualHostMap(candidate: unknown): Record<string, VirtualHost> | undefined {
  if (!isPlainObject(candidate) || isVirtualHostInstance(candidate)) {
    return undefined;
  }

  const entries = Object.entries(candidate);
  if (entries.length === 0) {
    return undefined;
  }

  const virtualHosts: Record<string, VirtualHost> = {};

  for (const [key, value] of entries) {
    if (!isVirtualHostInstance(value)) {
      return undefined;
    }
    virtualHosts[key] = value;
  }

  return virtualHosts;
}

/**
 * Memeriksa `export default` berupa object berisi instance `VirtualHost`
 * (`export default { localhost, devTunnelHost }` / `module.exports = { ... }`)
 * maupun named exports (`export { localhost, devTunnelHost }`).
 */
function findVirtualHostsExport(
  mod: Record<string, unknown>,
): Record<string, VirtualHost> | undefined {
  const result: Record<string, VirtualHost> = {};
  const modDefault = mod['default'];

  // 1. Cek export default langsung (`export default { ... }` atau `module.exports = { ... }`)
  const directMap = extractVirtualHostMap(modDefault);
  if (directMap) {
    Object.assign(result, directMap);
  } else if (isPlainObject(modDefault) && 'default' in modDefault) {
    // 2. Cek interop CJS hasil kompilasi TypeScript/Babel (`exports.default = { ... }`)
    const interopMap = extractVirtualHostMap(modDefault['default']);
    if (interopMap) {
      Object.assign(result, interopMap);
    }
  }

  // 3. Cek named exports (`export { localhost, devTunnelHost }` / `export const localhost = ...`)
  for (const [key, exportedValue] of Object.entries(mod)) {
    if (key === 'default' || key === '__esModule') continue;
    if (isVirtualHostInstance(exportedValue)) {
      result[key] = exportedValue;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Memuat modul consumer secara fresh (tanpa cache) untuk ESM, CommonJS, dan TypeScript.
 */
async function importFreshUniversalModule(filePath: string): Promise<Record<string, unknown>> {
  const ext = extname(filePath).toLowerCase();
  const isTypeScript = TS_EXTENSIONS.has(ext);
  const compiled = isTypeScript ? await compileDevTypeScript(process.cwd()) : undefined;

  ensureTsHooks();
  clearConsumerRequireCache(filePath);

  const entryUrl = pathToFileURL(filePath);
  const entry = entryUrl.href;
  const version = `${randomUUID()}:${entry}`;
  entryUrl.searchParams.set(CACHE_BUST_PARAM, version);
  activeCompilations.set(version, compiled);

  try {
    const imported = await nativeImport(entryUrl.href);
    // Dynamic imports can run after startup. Keep the newest output for each entry.
    if (compiled) latestCompilations.set(entry, compiled);
    else latestCompilations.delete(entry);
    return imported;
  } catch (error: unknown) {
    const err = error as { code?: string };

    if (TS_EXTENSIONS.has(ext) && err?.code === 'ERR_UNKNOWN_FILE_EXTENSION') {
      throw new Error(
        `Runtime (${process.version}) belum mendukung native TypeScript untuk "${filePath}". Gunakan Node.js >= 22.18 atau arahkan entryPointPath ke file hasil build (.js/.mjs/.cjs).`,
      );
    }

    if (isTypeScript && !compiled && error instanceof SyntaxError) {
      throw new MinahasaError(
        `Cannot load TypeScript entry ${filePath}: ${error.message}. For decorators or other compiler options, install TypeScript in the project and provide tsconfig.json.`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    activeCompilations.delete(version);
  }
}

/**
 * Mengembalikan fungsi loader `() => Promise<Record<string, VirtualHost> | undefined>`
 * untuk mendeteksi instance `VirtualHost` dari `export default` maupun named exports.
 * Setiap pemanggilan akan melewati cache sehingga aman dipanggil berulang kali oleh watcher.
 */
export function createVirtualHostDetector(
  entryPointPath: string,
): () => Promise<Record<string, VirtualHost> | undefined> {
  return async (): Promise<Record<string, VirtualHost> | undefined> => {
    const resolvedFile = resolveEntryFile(entryPointPath);

    if (!resolvedFile) {
      return undefined;
    }

    const loadedModule = await importFreshUniversalModule(resolvedFile);

    return findVirtualHostsExport(loadedModule);
  };
}
