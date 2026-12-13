import { existsSync, readFileSync, statSync } from 'node:fs';
import * as nodeModule from 'node:module';
import { extname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Minahasa from '../../client.js';

const CANDIDATE_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'];
const TS_EXTENSIONS = new Set(['.ts', '.mts', '.cts', '.tsx']);
const EXTENSIONLESS_TS_CANDIDATES = [
  '.ts',
  '.mts',
  '.cts',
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

let isTsHookRegistered = false;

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

/**
 * Mendaftarkan hook bawaan `node:module` (tanpa dependensi eksternal) untuk:
 * 1. Resolve import relatif `.js` -> `.ts` (NodeNext) maupun import tanpa ekstensi (Bundler).
 * 2. Transformasi TypeScript via `mode: 'transform'` agar parameter property
 *    (`constructor(private x)`), `enum`, dan `namespace` didukung tanpa flag CLI tambahan.
 */
function ensureTsHooks(): void {
  if (isTsHookRegistered) return;
  isTsHookRegistered = true;

  const mod = nodeModule as NodeModuleWithHooks;
  if (typeof mod.registerHooks !== 'function') {
    return;
  }

  mod.registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error: unknown) {
        const err = error as { code?: string };
        const parentURL = context.parentURL;

        if (
          (err?.code === 'ERR_MODULE_NOT_FOUND' || err?.code === 'ERR_UNSUPPORTED_DIR_IMPORT') &&
          parentURL &&
          parentURL.startsWith('file:') &&
          !parentURL.includes('/node_modules/') &&
          (specifier.startsWith('./') || specifier.startsWith('../'))
        ) {
          const ext = extname(specifier).toLowerCase();
          const mappedTsExt = JS_TO_TS_EXT_MAP[ext];

          if (mappedTsExt) {
            const tsSpecifier = `${specifier.slice(0, -ext.length)}${mappedTsExt}`;
            try {
              return nextResolve(tsSpecifier, context);
            } catch {
              // Lanjut lempar error asli jika file .ts tidak ditemukan
            }
          } else if (!ext) {
            for (const suffix of EXTENSIONLESS_TS_CANDIDATES) {
              try {
                return nextResolve(`${specifier}${suffix}`, context);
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

      if (
        (loaded.format === 'module-typescript' || loaded.format === 'commonjs-typescript') &&
        url.startsWith('file:') &&
        !url.includes('/node_modules/') &&
        typeof mod.stripTypeScriptTypes === 'function'
      ) {
        const source = decodeLoadedSource(loaded.source, url);
        const transformed = mod.stripTypeScriptTypes(source, {
          mode: 'transform',
          sourceMap: true,
          sourceUrl: url,
        });

        return {
          format: loaded.format === 'module-typescript' ? 'module' : 'commonjs',
          source: transformed,
          shortCircuit: true,
        };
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
 * Mengecek apakah value merupakan instance Minahasa.
 * Menyertakan fallback constructor name + duck-typing untuk mencegah dual-package hazard
 * (misal framework CLI berjalan dari `dist/cjs` sementara consumer mengimpor `dist/esm`).
 */
function isMinahasaInstance(value: unknown): value is Minahasa {
  if (!value || typeof value !== 'object') {
    return false;
  }

  if (value instanceof Minahasa) {
    return true;
  }

  const candidate = value as Partial<Minahasa>;
  return (
    value.constructor?.name === Minahasa.name &&
    typeof candidate.listen === 'function' &&
    typeof candidate.close === 'function'
  );
}

/**
 * Memeriksa export default (`export default app` / `module.exports = app`)
 * maupun seluruh named/object exports (`export { app }`, `export const app = ...`, `module.exports = { app }`).
 */
function findMinahasaExport(mod: Record<string, unknown>): Minahasa | undefined {
  const modDefault = mod['default'];

  // 1. Cek export default langsung (ESM `export default app` atau CJS `module.exports = app`)
  if (isMinahasaInstance(modDefault)) {
    return modDefault;
  }

  // 2. Cek interop CJS hasil transpile TypeScript/Babel (`exports.default = app`)
  const defaultExport = modDefault as Record<string, unknown> | undefined;
  if (
    defaultExport &&
    typeof defaultExport === 'object' &&
    isMinahasaInstance(defaultExport['default'])
  ) {
    return defaultExport['default'];
  }

  // 3. Cek seluruh named exports (`export { app }` atau `export const app = new Minahasa()`)
  for (const [key, exportedValue] of Object.entries(mod)) {
    if (key === 'default') continue;
    if (isMinahasaInstance(exportedValue)) {
      return exportedValue;
    }
  }

  // 4. Cek properti di dalam objek CJS (`module.exports = { app }`)
  if (defaultExport && typeof defaultExport === 'object') {
    for (const [key, exportedValue] of Object.entries(defaultExport)) {
      if (key === 'default') continue;
      if (isMinahasaInstance(exportedValue)) {
        return exportedValue;
      }
    }
  }

  return undefined;
}

/**
 * Memuat modul consumer secara native (ESM, CommonJS, dan TypeScript).
 */
async function importUniversalModule(filePath: string): Promise<Record<string, unknown>> {
  const fileUrl = pathToFileURL(filePath).href;
  const ext = extname(filePath).toLowerCase();

  ensureTsHooks();

  try {
    return await nativeImport(fileUrl);
  } catch (error: unknown) {
    const err = error as { code?: string };

    if (TS_EXTENSIONS.has(ext) && err?.code === 'ERR_UNKNOWN_FILE_EXTENSION') {
      throw new Error(
        `Runtime (${process.version}) belum mendukung native TypeScript untuk "${filePath}". Gunakan Node.js >= 22.18 atau arahkan entryPointPath ke file hasil build (.js/.mjs/.cjs).`,
      );
    }

    throw error;
  }
}

/**
 * Mengembalikan fungsi loader `() => Promise<Minahasa | undefined>`
 * untuk mendeteksi instance Minahasa dari `entryPointPath`.
 */
export function createMinahasaDetector(
  entryPointPath: string,
): () => Promise<Minahasa | undefined> {
  return async (): Promise<Minahasa | undefined> => {
    const resolvedFile = resolveEntryFile(entryPointPath);

    if (!resolvedFile) {
      return undefined;
    }

    const loadedModule = await importUniversalModule(resolvedFile);

    return findMinahasaExport(loadedModule);
  };
}
