import { existsSync, statSync, watch, type FSWatcher } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import type { VirtualHost } from '../../vhost.js';
import { createVirtualHostDetector } from './import-virtual-host.js';

const DEFAULT_DEBOUNCE_MS = 150;
const DEFAULT_WATCH_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs', '.json'] as const;
const DEFAULT_IGNORED_DIRS = [
  'node_modules',
  '.git',
  '.minahasa',
  'dist',
  'build',
  '.turbo',
  'coverage',
] as const;

export interface VirtualHostWatcherOptions {
  /** Direktori akar yang dipantau. Default: direktori tempat entryPointPath berada */
  watchDir?: string | undefined;
  /** Jeda debounce (ms) untuk menggabungkan event save beruntun dari editor. Default: 150 */
  debounceMs?: number | undefined;
  /** Ekstensi file yang memicu reload. Default: ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs', '.json'] */
  extensions?: readonly string[] | undefined;
  /** Nama folder yang diabaikan. Default: ['node_modules', '.git', 'dist', 'build', '.turbo', 'coverage'] */
  ignoredDirs?: readonly string[] | undefined;
  /** Dipanggil setiap kali VirtualHost berhasil dimuat ulang */
  onReload: (
    virtualHosts: Record<string, VirtualHost>,
    changedFiles: readonly string[],
  ) => void | Promise<void>;
  /** Dipanggil jika terjadi syntax/runtime error saat reload atau export VirtualHost tidak valid */
  onError?: ((error: Error, changedFiles: readonly string[]) => void) | undefined;
  /** AbortSignal opsional untuk menghentikan watcher secara otomatis */
  signal?: AbortSignal | undefined;
}

export interface VirtualHostWatcher {
  /** Direktori yang sedang dipantau */
  readonly watchDir: string;
  /** Memicu reload VirtualHost secara manual */
  reload: (changedFiles?: readonly string[]) => Promise<void>;
  /** Menghentikan watcher dan membersihkan timer aktif */
  close: () => void;
}

function resolveWatchDirectory(entryPointPath: string, customWatchDir?: string): string {
  if (customWatchDir) {
    return resolve(customWatchDir);
  }

  const resolvedEntry = resolve(entryPointPath);
  if (existsSync(resolvedEntry) && statSync(resolvedEntry).isDirectory()) {
    return resolvedEntry;
  }

  return dirname(resolvedEntry);
}

function normalizeExtension(ext: string): string {
  const lower = ext.toLowerCase();
  return lower.startsWith('.') ? lower : `.${lower}`;
}

function shouldIgnorePath(
  relativePath: string,
  allowedExtensions: ReadonlySet<string>,
  ignoredDirs: ReadonlySet<string>,
): boolean {
  const segments = relativePath.split(/[/\\]+/).filter((part) => part.length > 0);
  if (segments.length === 0) {
    return true;
  }

  for (const segment of segments) {
    if (ignoredDirs.has(segment)) {
      return true;
    }
  }

  const fileName = segments[segments.length - 1];
  if (!fileName || fileName.endsWith('~') || fileName.endsWith('.d.ts')) {
    return true;
  }

  const ext = extname(fileName).toLowerCase();
  return !allowedExtensions.has(ext);
}

function toError(err: unknown): Error {
  if (err instanceof Error) {
    return err;
  }
  return new Error(typeof err === 'string' ? err : 'Unknown error while reloading VirtualHost');
}

/**
 * Memantau perubahan file pada direktori consumer dan memuat ulang
 * seluruh `VirtualHost` secara fresh tanpa cache.
 */
export function watchVirtualHosts(
  entryPointPath: string,
  options: VirtualHostWatcherOptions,
): VirtualHostWatcher {
  const watchDir = resolveWatchDirectory(entryPointPath, options.watchDir);
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const allowedExtensions = new Set(
    (options.extensions ?? DEFAULT_WATCH_EXTENSIONS).map(normalizeExtension),
  );
  const ignoredDirs = new Set(options.ignoredDirs ?? DEFAULT_IGNORED_DIRS);
  const detectVirtualHosts = createVirtualHostDetector(entryPointPath);

  const pendingFiles = new Set<string>();
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let isReloading = false;
  let hasQueuedReload = false;
  let isClosed = false;

  const executeReload = async (manualFiles?: readonly string[]): Promise<void> => {
    if (isClosed) {
      return;
    }

    if (manualFiles) {
      for (const file of manualFiles) {
        pendingFiles.add(file);
      }
    }

    if (isReloading) {
      hasQueuedReload = true;
      return;
    }

    isReloading = true;
    const changedFiles = Array.from(pendingFiles);
    pendingFiles.clear();

    try {
      const virtualHosts = await detectVirtualHosts();

      if (!virtualHosts) {
        throw new Error(
          `Tidak ditemukan export default berisi instance VirtualHost pada "${entryPointPath}".`,
        );
      }

      if (!isClosed) {
        await options.onReload(virtualHosts, changedFiles);
      }
    } catch (error: unknown) {
      if (!isClosed && options.onError) {
        options.onError(toError(error), changedFiles);
      }
    } finally {
      isReloading = false;

      if (!isClosed && (hasQueuedReload || pendingFiles.size > 0)) {
        hasQueuedReload = false;
        void executeReload();
      }
    }
  };

  const scheduleReload = (relativeFile: string): void => {
    if (isClosed) {
      return;
    }

    pendingFiles.add(resolve(watchDir, relativeFile));

    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
    }

    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      void executeReload();
    }, debounceMs);
  };

  const watcher: FSWatcher = watch(watchDir, { recursive: true }, (_eventType, filename) => {
    if (!filename || isClosed) {
      return;
    }

    const relativePath = typeof filename === 'string' ? filename : String(filename);
    if (shouldIgnorePath(relativePath, allowedExtensions, ignoredDirs)) {
      return;
    }

    scheduleReload(relativePath);
  });

  watcher.on('error', (error: unknown) => {
    if (!isClosed && options.onError) {
      options.onError(toError(error), []);
    }
  });

  const close = (): void => {
    if (isClosed) {
      return;
    }
    isClosed = true;

    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
      debounceTimer = undefined;
    }

    pendingFiles.clear();
    watcher.close();

    if (options.signal) {
      options.signal.removeEventListener('abort', close);
    }
  };

  if (options.signal) {
    if (options.signal.aborted) {
      close();
    } else {
      options.signal.addEventListener('abort', close, { once: true });
    }
  }

  return {
    watchDir,
    reload: executeReload,
    close,
  };
}
