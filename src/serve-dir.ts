import type { BigIntStats, Dir } from 'node:fs';
import { opendir, realpath, stat } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import {
  directoryAssetParam,
  directoryListingStyle,
  directoryPlayerScript,
  escapeHtml,
  listingEnd,
  listingStart,
  videoPage,
  videoWatchQuery,
} from './directory-listing.js';
import {
  FileNotFoundError,
  inferFileContentType,
  isMissingFilePath,
  isWithinRoot,
} from './file-response.js';
import { getRequestOrigin } from './http.js';
import { setRequestMatch } from './request-observation.js';
import type { MinahasaRequest, MinahasaResponse, ServeDirOptions } from './types.js';
import { readVideoMetadata } from './video-metadata.js';
import { joinPaths, normalizePath } from './utils/path.js';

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

function encodePath(segments: readonly string[]): string {
  return `/${segments.map(encodeURIComponent).join('/')}`;
}

function mediaKind(filename: string, sourcePath?: string): 'audio' | 'video' | undefined {
  const kind = inferFileContentType(filename.trim(), sourcePath)?.split('/', 1)[0];
  if (kind === 'audio' || kind === 'video') return kind;
  return undefined;
}

async function* renderListing(
  directory: Dir,
  root: string,
  entry: DirectoryEntry,
  mount: DirectoryMount,
  path: RequestPath,
  origin: string,
) {
  const childPrefix = path.pathname === '/' ? '/' : `${path.pathname}/`;
  const canonical = `${origin}${encodePath(path.segments)}${path.segments.length ? '/' : ''}`;
  yield listingStart(childPrefix, canonical, mount.mediaPlayback);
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
    const source = `./${encodeURIComponent(name)}${suffix}`;
    const label = `${escapeHtml(name)}${suffix}`;
    const kind = isDirectory ? undefined : mediaKind(name, sourcePath);
    const preview = kind !== undefined && mount.mediaPlayback;
    const download = !isDirectory && !preview;
    const href = preview && kind === 'video' ? `${source}${videoWatchQuery}` : source;
    const attributes = preview
      ? ` data-media="${kind}" data-media-src="${source}"`
      : download
        ? ' download'
        : '';
    const action = preview ? 'Play' : download ? 'Download' : '';
    yield `<li><a class="entry${isDirectory ? ' folder' : ''}" href="${href}" title="${label}"${attributes}><span class="entry-name">${label}</span>${action ? `<span class="entry-action">${action}</span>` : ''}</a></li>\n`;
  }
  yield listingEnd(mount.mediaPlayback);
}

async function sendListingAsset(
  asset: 'style' | 'player',
  response: MinahasaResponse,
): Promise<void> {
  const body = asset === 'style' ? directoryListingStyle : directoryPlayerScript;
  const contentType = asset === 'style' ? 'text/css' : 'text/javascript';
  await response.sendFile(Buffer.from(body), { contentType: `${contentType}; charset=utf-8` });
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
    setRequestMatch(request, 'route', mount.prefix);
    await sendListingAsset(asset, response);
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
    const origin = getRequestOrigin(request) ?? '';
    await response.sendFile(
      Readable.from(renderListing(directory, root, entry, mount, path, origin)),
      { contentType: 'text/html; charset=utf-8' },
    );
    return true;
  } finally {
    await directory.close();
  }
}

export function resolveDirectoryMounts(
  mounts: readonly DirectoryMount[],
  basePrefix = '',
): readonly DirectoryMount[] {
  if (!mounts.length || !basePrefix) return mounts;
  const normalizedBase = normalizePath(basePrefix);
  if (normalizedBase === '/') return mounts;

  return mounts.map((mount) => ({
    ...mount,
    prefix: joinPaths(normalizedBase, mount.prefix),
    exclude: mount.exclude.map((excluded) => joinPaths(normalizedBase, excluded)),
  }));
}

function matchDirectoryRequest(
  mounts: readonly DirectoryMount[],
  request: MinahasaRequest,
): { mount: DirectoryMount; path: RequestPath; segments: string[] } | undefined {
  if (!mounts.length) return undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') return undefined;
  const path = parseRequestPath(request.url);
  if (!path) return undefined;

  const mount = mounts.find(({ prefix }) => matchesPrefix(path.pathname, prefix));
  if (!mount || mount.exclude.some((prefix) => matchesPrefix(path.pathname, prefix))) {
    return undefined;
  }

  const segments = path.segments.slice(
    mount.prefix === '/' ? 0 : mount.prefix.split('/').length - 1,
  );
  if (segments.some((name) => name.startsWith('.'))) return undefined;

  return { mount, path, segments };
}

export function matchesDirectory(
  mounts: readonly DirectoryMount[],
  request: MinahasaRequest,
): boolean {
  return matchDirectoryRequest(mounts, request) !== undefined;
}

export async function serveDirectory(
  mounts: readonly DirectoryMount[],
  request: MinahasaRequest,
  response: MinahasaResponse,
): Promise<boolean> {
  if (response.destroyed) return true;
  const matched = matchDirectoryRequest(mounts, request);
  if (!matched) return false;
  const { mount, path, segments } = matched;
  const { prefix, mediaPlayback } = mount;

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
      if (mediaPlayback && path.search) {
        const query = new URLSearchParams(path.search);
        if (query.get('watch') === '1' && mediaKind(filename, entry.path) === 'video') {
          setRequestMatch(request, 'route', prefix);
          if (query.get(directoryAssetParam) === 'style') {
            await sendListingAsset('style', response);
          } else {
            const source = encodePath(path.segments);
            const contentUrl = `${getRequestOrigin(request) ?? ''}${source}`;
            const metadataPath = join(...segments.slice(0, -1), `.${filename}.json`);
            const metadata = await readVideoMetadata(root, metadataPath, contentUrl);
            const title =
              metadata?.title ??
              (filename.slice(0, filename.length - extname(filename).length).trim() || filename);
            const page = videoPage({
              title,
              description: metadata?.description ?? `Watch ${title}.`,
              source,
              contentUrl,
              thumbnailUrl: metadata?.thumbnailUrl,
              uploadDate: metadata?.uploadDate,
            });
            await response.sendFile(Buffer.from(page), { contentType: 'text/html; charset=utf-8' });
          }
          return true;
        }
      }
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
    if (!mediaPlayback && mediaKind(filename, entry.path)) {
      await response.download(source, { root, filename });
    } else {
      await response.sendFile(source, { root, filename });
    }
    return true;
  }
}
