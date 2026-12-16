import { once } from 'node:events';
import { constants } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { validateHeaderValue } from 'node:http';
import type { ServerResponse } from 'node:http';
import { basename, extname, isAbsolute, parse, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FileResponseOptions, FileResponseSource } from './types.js';

const contentTypes = new Map(
  Object.entries({
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.gif': 'image/gif',
    '.ico': 'image/vnd.microsoft.icon',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.m4v': 'video/mp4',
    '.mov': 'video/quicktime',
    '.mp4': 'video/mp4',
    '.mpeg': 'video/mpeg',
    '.ogv': 'video/ogg',
    '.webm': 'video/webm',
    '.aac': 'audio/aac',
    '.flac': 'audio/flac',
    '.m4a': 'audio/mp4',
    '.mp3': 'audio/mpeg',
    '.oga': 'audio/ogg',
    '.ogg': 'audio/ogg',
    '.opus': 'audio/ogg',
    '.wav': 'audio/wav',
    '.pdf': 'application/pdf',
    '.7z': 'application/x-7z-compressed',
    '.gz': 'application/gzip',
    '.rar': 'application/vnd.rar',
    '.tar': 'application/x-tar',
    '.tgz': 'application/gzip',
    '.zip': 'application/zip',
    '.css': 'text/css; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.mjs': 'text/javascript; charset=utf-8',
    '.map': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
    '.wasm': 'application/wasm',
    '.webmanifest': 'application/manifest+json',
    '.otf': 'font/otf',
    '.ttf': 'font/ttf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
  }),
);

export function inferFileContentType(filename: string | undefined, sourceName?: string) {
  return (
    contentTypes.get(extname(filename ?? '').toLowerCase()) ??
    contentTypes.get(extname(sourceName ?? '').toLowerCase())
  );
}

export class FileNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(options?: ErrorOptions) {
    super('Not Found', options);
    this.name = 'FileNotFoundError';
  }
}

export async function openLocalFile(source: string, root: string | undefined) {
  let handle: FileHandle | undefined;
  try {
    if (source.includes('\0')) throw new FileNotFoundError();
    let path = resolve(source);
    let canonicalRoot: string | undefined;

    if (root !== undefined) {
      const base = resolve(root);
      path = resolve(base, source);
      const offset = relative(base, path);
      if (
        parse(source).root ||
        (sep === '\\' && source.includes(':')) ||
        isAbsolute(offset) ||
        offset === '..' ||
        offset.startsWith(`..${sep}`)
      ) {
        throw new FileNotFoundError();
      }

      canonicalRoot = await realpath(base);
      path = await realpath(path);
      if (!isWithinRoot(canonicalRoot, path)) throw new FileNotFoundError();
    } else {
      path = await realpath(path);
    }

    const initial = await stat(path, { bigint: true });
    if (!initial.isFile()) throw new FileNotFoundError();
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
    handle = await open(path, flags);
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile()) throw new FileNotFoundError();

    if (canonicalRoot !== undefined) {
      // Check again after opening and tie the checked path to the descriptor used for streaming.
      const canonicalPath = await realpath(path);
      if (!isWithinRoot(canonicalRoot, canonicalPath)) throw new FileNotFoundError();
      const verified = await stat(canonicalPath, { bigint: true });
      if (opened.dev !== verified.dev || opened.ino !== verified.ino) throw new FileNotFoundError();
    }

    return { handle, size: Number(opened.size) };
  } catch (error) {
    await handle?.close();
    if (isMissingFilePath(error)) {
      throw new FileNotFoundError({ cause: error });
    }
    throw error;
  }
}

export function isMissingFilePath(error: unknown): boolean {
  const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
  return code !== undefined && ['ENOENT', 'ENOTDIR', 'EISDIR', 'ELOOP'].includes(code);
}

export function isWithinRoot(root: string, path: string): boolean {
  // Real paths preserve the filesystem's casing, including case-sensitive directories on Windows.
  return path.startsWith(root.endsWith(sep) ? root : root + sep);
}

function cleanFilename(value: string | undefined): string | undefined {
  const filename = value
    ?.split(/[\\/]/)
    .at(-1)
    ?.replace(/[\x00-\x1f\x7f-\x9f]/g, '')
    .trim();
  return filename && filename !== '.' && filename !== '..' ? filename.toWellFormed() : undefined;
}

function contentDisposition(kind: 'inline' | 'attachment', filename: string | undefined): string {
  if (!filename) return kind;
  const fallback = filename.replace(/[^\x20-\x7e]|%(?=[\da-f]{2})/gi, '_');
  const disposition = `${kind}; filename="${fallback.replaceAll('"', '\\"')}"`;
  if (filename === fallback) return disposition;
  const utf8 = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${disposition}; filename*=UTF-8''${utf8}`;
}

type ByteRange = { start: number; end: number };

function byteRange(
  header: string | undefined,
  size: number,
): ByteRange | 'unsatisfiable' | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? '');
  const [, first = '', last = ''] = match ?? [];
  if (!first && !last) return undefined;

  const length = BigInt(size);
  if (!first) {
    const suffix = BigInt(last);
    if (length === 0n || suffix === 0n) return 'unsatisfiable';
    return { start: suffix >= length ? 0 : Number(length - suffix), end: size - 1 };
  }

  const start = BigInt(first);
  const end = last ? BigInt(last) : length - 1n;
  if (last && end < start) return undefined;
  if (start >= length) return 'unsatisfiable';
  return { start: Number(start), end: end >= length ? size - 1 : Number(end) };
}

function matchesIfRange(response: ServerResponse): boolean {
  const validator = response.req.headers['if-range'];
  if (validator === undefined) return true;
  if (typeof validator !== 'string') return false;
  if (/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(validator)) {
    return validator === response.getHeader('ETag');
  }
  return (
    validator === response.getHeader('Last-Modified') &&
    new Date(validator).toUTCString() === validator
  );
}

async function streamFile(
  stream: Readable,
  response: ServerResponse,
  writeHeaders: () => void,
  length: number | undefined,
): Promise<void> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  response.once('close', abort);
  if (response.destroyed) abort();

  try {
    // Keep ServerResponse out of the pipeline so a read error can reach onError before headers.
    await pipeline(
      stream,
      async (chunks, { signal = controller.signal } = {}) => {
        let remaining = length;
        for await (const chunk of chunks) {
          if (typeof chunk !== 'string' && !(chunk instanceof Uint8Array)) {
            throw new TypeError('File streams must produce strings or byte chunks.');
          }
          if (remaining !== undefined) {
            remaining -= typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.byteLength;
            if (remaining < 0) throw new Error('File stream exceeded Content-Length.');
          }
          if (!response.headersSent) writeHeaders();
          if (!response.write(chunk)) await once(response, 'drain', { signal });
        }
        if (remaining) throw new Error('File stream ended before Content-Length.');
      },
      { signal: controller.signal },
    );

    if (response.destroyed) return;
    if (!response.headersSent) {
      writeHeaders();
      if (length === undefined) response.flushHeaders();
    }
    response.end();
  } catch (error) {
    if (controller.signal.aborted) return;
    if (response.headersSent) response.destroy();
    throw error;
  } finally {
    response.off('close', abort);
  }
}

export async function sendFile(
  response: ServerResponse,
  source: FileResponseSource,
  disposition: 'inline' | 'attachment',
  options: FileResponseOptions = {},
): Promise<void> {
  let file: Awaited<ReturnType<typeof openLocalFile>> | undefined;
  try {
    if (response.writableEnded || response.destroyed) return;
    if (response.headersSent) throw new Error('Response already committed.');

    if (typeof source === 'string') file = await openLocalFile(source, options.root);

    if (response.destroyed || response.writableEnded) return;
    if (response.headersSent) throw new Error('Response already committed.');
    const blob = source instanceof Blob ? source : undefined;
    const bytes = source instanceof Uint8Array ? source : undefined;
    const size = file?.size ?? blob?.size ?? bytes?.byteLength;
    const length = size ?? options.contentLength;
    if (length !== undefined && (!Number.isSafeInteger(length) || length < 0)) {
      throw new RangeError('File content length must be a non-negative safe integer.');
    }

    const sourceName =
      typeof source === 'string'
        ? basename(source)
        : source instanceof File
          ? source.name
          : undefined;
    const filename = cleanFilename(options.filename) ?? cleanFilename(sourceName);
    const inferredType = inferFileContentType(filename, sourceName);
    const contentType =
      options.contentType ??
      response.getHeader('Content-Type') ??
      (blob?.type || inferredType || 'application/octet-stream');
    validateHeaderValue('Content-Type', String(contentType));
    const downloadName = contentDisposition(disposition, filename);
    const method = response.req.method;
    const status = response.statusCode;
    const forbidsLength = status < 200 || status === 204 || status === 205;
    const range =
      size !== undefined && method === 'GET' && status === 200 && matchesIfRange(response)
        ? byteRange(response.req.headers.range, size)
        : undefined;

    function writeHeaders() {
      response.setHeader('Content-Type', contentType);
      response.setHeader('Content-Disposition', downloadName);
      if (size !== undefined) response.setHeader('Accept-Ranges', 'bytes');
      else response.removeHeader('Accept-Ranges');

      let contentLength = length;
      if (range === 'unsatisfiable') {
        response.statusCode = 416;
        response.setHeader('Content-Range', `bytes */${size}`);
        contentLength = 0;
      } else if (range) {
        response.statusCode = 206;
        response.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
        contentLength = range.end - range.start + 1;
      }

      if (contentLength === undefined || forbidsLength) {
        response.removeHeader('Content-Length');
      } else {
        response.removeHeader('Transfer-Encoding');
        response.setHeader('Content-Length', contentLength);
      }
    }

    if (method === 'HEAD' || forbidsLength || status === 304 || range === 'unsatisfiable') {
      writeHeaders();
      response.end();
      return;
    }

    const start = range?.start ?? 0;
    const end = range ? range.end + 1 : size;
    if (bytes || size === 0) {
      writeHeaders();
      response.end(bytes?.subarray(start, end));
      return;
    }

    const stream = file
      ? file.handle.createReadStream({ start, end: range?.end ?? file.size - 1 })
      : blob
        ? Readable.fromWeb((range ? blob.slice(start, end) : blob).stream())
        : source;
    if (!(stream instanceof Readable)) throw new TypeError('Unsupported file response source.');
    const streamLength = range ? range.end - range.start + 1 : length;
    await streamFile(stream, response, writeHeaders, streamLength);
  } finally {
    if (source instanceof Readable && !source.readableEnded && !source.destroyed) source.destroy();
    await file?.handle.close();
  }
}
