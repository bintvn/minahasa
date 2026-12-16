import type { BigIntStats, Dir } from 'node:fs';
import { opendir, realpath, stat } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import {
  directoryAssetParam,
  directoryListingStyle,
  directoryPlayerScript,
  listingEnd,
  listingStart,
} from './directory-listing.js';
import {
  FileNotFoundError,
  inferFileContentType,
  isMissingFilePath,
  isWithinRoot,
} from './file-response.js';
import { setRequestMatch } from './request-observation.js';
import type { MinahasaRequest, MinahasaResponse, ServeDirOptions } from './types.js';

export type DirectoryMount = {
  prefix: string;
  root: string;
  index: readonly string[];
  listing: boolean;
  mediaPlayback: boolean;
  spa: boolean;
  exclude: readonly string[];
};

type RequestPath = {
  pathname: string;
  segments: string[];
  trailingSlash: boolean;
  search: string;
};

type DirectoryEntry = { path: string; stats: BigIntStats };
const blocked = Symbol('blocked directory entry');

function validSegment(segment: string): boolean {
  if (!segment || segment === '.' || segment === '..' || /[\\/\x00-\x1f\x7f]/.test(segment)) {
    return false;
  }
  // Win32 can alias names with a trailing dot or space, or interpret a colon as a stream.
  return sep !== '\\' || !/[:<>"|?*]|[. ]$/.test(segment);
}

function normalizePrefix(prefix: string): string {
  const normalized = prefix.length > 1 ? prefix.replace(/\/$/, '') : prefix;
  if (
    !prefix.startsWith('/') ||
    prefix.startsWith('//') ||
    /[%?#]/.test(prefix) ||
    (normalized !== '/' && !normalized.slice(1).split('/').every(validSegment))
  ) {
    throw new TypeError('Static directory prefixes must be absolute URL paths.');
  }
  return normalized;
}

export function createDirectoryMount(
  prefix: string,
  root: string,
  options: ServeDirOptions = {},
): DirectoryMount {
  if (!root.trim() || root.includes('\0')) {
    throw new TypeError('A static directory root is required.');
  }
  const indexes = options.index ?? 'index.html';
  const index = typeof indexes === 'string' ? [indexes] : [...indexes];
  if (index.some((name) => !validSegment(name) || name.startsWith('.'))) {
    throw new TypeError('Static directory indexes must be public filenames.');
  }
  return {
    prefix: normalizePrefix(prefix),
    root: resolve(root),
    index,
    listing: options.listing ?? true,
    mediaPlayback: options.mediaPlayback ?? true,
    spa: options.spa ?? false,
    exclude: options.exclude?.map(normalizePrefix) ?? [],
  };
}

function parseRequestPath(url: string | undefined): RequestPath | undefined {
  if (!url?.startsWith('/') || url.startsWith('//')) return;
  const queryStart = url.indexOf('?');
  const rawPath = queryStart === -1 ? url : url.slice(0, queryStart);
  if (rawPath.includes('#')) return;
  const trailingSlash = rawPath.endsWith('/');
  const rawSegments = rawPath.slice(1, trailingSlash ? -1 : undefined);

  // WHATWG URL parsing can normalize dot segments before request.path is populated.
  let segments: string[];
  try {
    segments = rawSegments ? rawSegments.split('/').map(decodeURIComponent) : [];
  } catch {
    return;
  }
  if (!segments.every(validSegment)) return;
  return {
    pathname: `/${segments.join('/')}`,
    segments,
    trailingSlash,
    search: queryStart === -1 ? '' : url.slice(queryStart),
  };
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return prefix === '/' || pathname === prefix || pathname.startsWith(`${prefix}/`);
}

async function findEntry(
  root: string,
  path: string,
): Promise<DirectoryEntry | typeof blocked | undefined> {
  try {
    const canonical = await realpath(path);
    if (canonical !== root && !isWithinRoot(root, canonical)) return blocked;
    if (
      relative(root, canonical)
        .split(sep)
        .some((name) => name.startsWith('.'))
    )
      return blocked;
    return { path: canonical, stats: await stat(canonical, { bigint: true }) };
  } catch (error) {
    if (!isMissingFilePath(error)) throw error;
    return undefined;
  }
}

async function findIndex(root: string, directory: string, indexes: readonly string[]) {
  for (const filename of indexes) {
    const entry = await findEntry(root, join(directory, filename));
    if (entry && entry !== blocked && entry.stats.isFile()) return { entry, filename };
  }
  return undefined;
}

function acceptsHtml(accept: string | undefined): boolean {
  return (
    accept?.split(',').some((value) => {
      const [type, ...parameters] = value.trim().toLowerCase().split(';');
      if (type?.trim() !== 'text/html') return false;
      const quality = parameters.map((parameter) => parameter.trim()).find((p) => /^q\s*=/.test(p));
      const weight = quality ? Number(quality.slice(quality.indexOf('=') + 1)) : 1;
      return weight > 0 && weight <= 1;
    }) ?? false
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function encodePath(segments: readonly string[]): string {
  return `/${segments.map(encodeURIComponent).join('/')}`;
}

function fileKind(filename: string, sourcePath?: string): 'audio' | 'video' | 'image' | undefined {
  const kind = inferFileContentType(filename.trim(), sourcePath)?.split('/', 1)[0];
  if (kind === 'audio' || kind === 'video' || kind === 'image') return kind;
  return undefined;
}

async function* renderListing(
  directory: Dir,
  root: string,
  entry: DirectoryEntry,
  mount: DirectoryMount,
  path: RequestPath,
) {
  const childPrefix = path.pathname === '/' ? '/' : `${path.pathname}/`;
  const title = `Index of ${escapeHtml(childPrefix)}`;
  yield listingStart(title, mount.mediaPlayback);
  if (path.pathname !== mount.prefix) {
    yield '<li><a class="entry folder" href="../"><span class="entry-name">Parent directory</span></a></li>\n';
  }

  for (let item = await directory.read(); item; item = await directory.read()) {
    const name = item.name;
    if (!validSegment(name) || name.startsWith('.')) continue;
    if (mount.exclude.some((prefix) => matchesPrefix(`${childPrefix}${name}`, prefix))) continue;

    let isDirectory = item.isDirectory();
    let sourcePath: string | undefined;
    if (item.isSymbolicLink()) {
      const target = await findEntry(root, join(entry.path, name));
      if (!target || target === blocked) continue;
      isDirectory = target.stats.isDirectory();
      if (!isDirectory && !target.stats.isFile()) continue;
      sourcePath = target.path;
    } else if (!isDirectory && !item.isFile()) {
      continue;
    }
    const suffix = isDirectory ? '/' : '';
    const href = `./${encodeURIComponent(name)}${suffix}`;
    const label = `${escapeHtml(name)}${suffix}`;
    const kind = isDirectory ? undefined : fileKind(name, sourcePath);
    const media = kind === 'audio' || kind === 'video';
    const preview = media && mount.mediaPlayback;
    const download = kind === 'image' || (media && !preview);
    const attributes = preview ? ` data-media="${kind}"` : download ? ' download' : '';
    const action = preview ? 'Play' : download ? 'Download' : '';
    yield `<li><a class="entry${isDirectory ? ' folder' : ''}" href="${href}" title="${label}"${attributes}><span class="entry-name">${label}</span>${action ? `<span class="entry-action">${action}</span>` : ''}</a></li>\n`;
  }
  yield listingEnd(mount.mediaPlayback);
}

async function serveListing(
  root: string,
  entry: DirectoryEntry,
  mount: DirectoryMount,
  path: RequestPath,
  request: MinahasaRequest,
  response: MinahasaResponse,
): Promise<boolean> {
  const asset = new URLSearchParams(path.search).get(directoryAssetParam);
  if (asset === 'style' || (asset === 'player' && mount.mediaPlayback)) {
    const body = asset === 'style' ? directoryListingStyle : directoryPlayerScript;
    const contentType = asset === 'style' ? 'text/css' : 'text/javascript';
    setRequestMatch(request, 'route', mount.prefix);
    await response.sendFile(Buffer.from(body), { contentType: `${contentType}; charset=utf-8` });
    return true;
  }

  const directory = await opendir(entry.path);
  try {
    const verified = await findEntry(root, entry.path);
    if (
      !verified ||
      verified === blocked ||
      verified.stats.dev !== entry.stats.dev ||
      verified.stats.ino !== entry.stats.ino
    ) {
      return false;
    }
    setRequestMatch(request, 'route', mount.prefix);
    await response.sendFile(Readable.from(renderListing(directory, root, entry, mount, path)), {
      contentType: 'text/html; charset=utf-8',
    });
    return true;
  } finally {
    await directory.close();
  }
}

export async function serveDirectory(
  mounts: readonly DirectoryMount[],
  request: MinahasaRequest,
  response: MinahasaResponse,
): Promise<boolean> {
  if (response.destroyed) return true;
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const path = parseRequestPath(request.url);
  if (!path) return false;

  const mount = mounts.find(({ prefix }) => matchesPrefix(path.pathname, prefix));
  if (!mount || mount.exclude.some((prefix) => matchesPrefix(path.pathname, prefix))) return false;
  const { prefix, mediaPlayback } = mount;
  const segments = path.segments.slice(prefix === '/' ? 0 : prefix.split('/').length - 1);
  if (segments.some((name) => name.startsWith('.'))) return false;

  try {
    const root = await realpath(mount.root);
    const entry = await findEntry(root, join(root, ...segments));
    if (entry === blocked) return false;

    if (entry?.stats.isDirectory()) {
      if (!path.trailingSlash) {
        setRequestMatch(request, 'route', prefix);
        response.writeHead(308, { Location: `${encodePath(path.segments)}/${path.search}` });
        response.end();
        return true;
      }
      const index = await findIndex(root, entry.path, mount.index);
      if (index) return await send(index.entry, root, index.filename);
      return mount.listing && (await serveListing(root, entry, mount, path, request, response));
    }

    const filename = segments.at(-1);
    if (entry) {
      if (!filename || path.trailingSlash || !entry.stats.isFile()) return false;
      return await send(entry, root, filename);
    }

    if (!mount.spa || extname(filename ?? '')) return false;
    response.appendHeader('Vary', 'Accept');
    if (!acceptsHtml(request.headers.accept)) return false;
    const index = await findIndex(root, root, mount.index);
    return index ? await send(index.entry, root, index.filename) : false;
  } catch (error) {
    if (!response.headersSent && (error instanceof FileNotFoundError || isMissingFilePath(error))) {
      setRequestMatch(request, 'unmatched');
      return false;
    }
    throw error;
  }

  async function send(entry: DirectoryEntry, root: string, filename: string): Promise<boolean> {
    setRequestMatch(request, 'route', prefix);
    const source = relative(root, entry.path);
    const kind = fileKind(filename, entry.path);
    if (!mediaPlayback && (kind === 'audio' || kind === 'video')) {
      await response.download(source, { root, filename });
    } else {
      await response.sendFile(source, { root, filename });
    }
    return true;
  }
}
