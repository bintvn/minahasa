import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { sendFile } from './file-response.js';
import type { MinahasaRequest, MinahasaResponse, TrustProxy } from './types.js';

function normalizeHost(rawHost: string | undefined): string {
  const host = rawHost?.trim().toLowerCase() ?? '';
  if (host.startsWith('[')) {
    const closingBracket = host.indexOf(']');
    if (closingBracket !== -1) return host.slice(1, closingBracket);
  }

  return host.split(':')[0]?.trimEnd() ?? '';
}

function extractForwardedIp(
  req: IncomingMessage,
  trustProxy: true | TrustProxy,
  peer: string,
): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (trustProxy === true) {
    if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0]?.trim() ?? '';
    const realIp = req.headers['x-real-ip'];
    return typeof realIp === 'string' && realIp ? realIp.trim() : peer;
  }

  let address = peer;
  const values = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
  const chain = values?.split(',').reverse() ?? [];
  for (const [hop, entry] of chain.entries()) {
    if (hop > 0 && trustProxy(address, hop) !== true) break;
    const previous = entry.trim();
    if (!isIP(previous)) break;
    address = previous;
  }
  return address;
}

function parseQuery(searchParams: URLSearchParams): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};

  for (const [key, value] of searchParams.entries()) {
    const existing = Object.hasOwn(query, key) ? query[key] : undefined;

    if (existing === undefined) {
      Object.defineProperty(query, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      query[key] = [existing, value];
    }
  }

  return query;
}

const requestBodyError = Symbol.for('minahasa.error.requestBody');

export class RequestBodyError extends Error {
  readonly [requestBodyError] = true;

  constructor(
    readonly statusCode: 400 | 413 | 415,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'RequestBodyError';
  }
}

export function isRequestBodyError(error: unknown): error is RequestBodyError {
  return error instanceof Error && requestBodyError in error;
}

export function validateBodyLimit(maxBytes: number): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('maxBodyBytes must be a non-negative safe integer.');
  }
}

// Keep the override on the request so both package entry points see the active route's limit.
const bodyLimitKey = Symbol.for('minahasa.request.bodyLimit');
const defaultBodyLimitKey = Symbol.for('minahasa.request.defaultBodyLimit');
const requestAuthorityKey = Symbol.for('minahasa.request.authority');
type BodyLimit = number | (() => number | undefined);
type RequestWithBodyLimit = MinahasaRequest & {
  [bodyLimitKey]: BodyLimit | undefined;
  [defaultBodyLimitKey]: number;
};
type RequestWithAuthority = IncomingMessage & {
  [requestAuthorityKey]?: { authority: string | undefined; protocol: string };
};

export function setBodyLimit(request: MinahasaRequest, limit: BodyLimit | undefined): void {
  (request as RequestWithBodyLimit)[bodyLimitKey] = limit;
}

export function getDefaultBodyLimit(request: MinahasaRequest): number {
  return (request as RequestWithBodyLimit)[defaultBodyLimitKey];
}

export function getRequestOrigin(request: IncomingMessage): string | undefined {
  const target = (request as RequestWithAuthority)[requestAuthorityKey];
  const authority = (target?.authority ?? request.headers.host)?.trim();
  if (!authority || /[/?#@\\\s]/.test(authority)) return undefined;
  const protocol = target?.protocol.toLowerCase() === 'https' ? 'https' : 'http';
  return URL.parse(`${protocol}://${authority}`)?.origin;
}

function readRawBody(req: IncomingMessage, maxBytes: number): Promise<Buffer<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    if (req.readableEnded) {
      resolve(Buffer.alloc(0));

      return;
    }

    if (req.destroyed || req.readableAborted) {
      reject(new Error('Request body was aborted.'));
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;

    function onData(chunk: Buffer | string) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += bytes.length;

      if (totalBytes > maxBytes) {
        chunks.length = 0;

        req.off('data', onData);
        req.resume();

        reject(new RequestBodyError(413, 'Payload Too Large'));

        return;
      }

      chunks.push(bytes);
    }

    function cleanup() {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('close', onClose);
    }

    function onEnd() {
      cleanup();
      if (totalBytes <= maxBytes) {
        resolve(Buffer.concat(chunks, totalBytes));
      }
    }

    function onError(error: Error) {
      cleanup();
      reject(error);
    }

    function onClose() {
      onError(new Error('Request body was aborted.'));
    }

    req.on('data', onData);
    req.once('end', onEnd);
    req.once('error', onError);
    req.once('close', onClose);
  });
}

async function parseFormData(body: Buffer<ArrayBuffer>, contentType: string): Promise<FormData> {
  try {
    return await new Response(body, { headers: { 'content-type': contentType } }).formData();
  } catch (cause) {
    throw new RequestBodyError(400, 'Malformed Form Data', { cause });
  }
}

export function enhanceRequest(
  req: IncomingMessage,
  id: string,
  trustProxy: boolean | TrustProxy,
  maxBodyBytes: number,
): MinahasaRequest {
  const peer = req.socket.remoteAddress ?? '';
  const trustedProxy =
    trustProxy === true ||
    (typeof trustProxy === 'function' && !!peer && trustProxy(peer, 0) === true)
      ? trustProxy
      : false;
  const headerIndex = trustedProxy === true ? 0 : -1;
  const hostHeader = trustedProxy && req.headers['x-forwarded-host'];
  const forwardedHost = Array.isArray(hostHeader) ? hostHeader.at(headerIndex) : hostHeader;
  const forwardedProto = trustedProxy && req.headers['x-forwarded-proto'];
  const authority =
    forwardedHost && forwardedHost.trim()
      ? forwardedHost.split(',').at(headerIndex)
      : req.headers.host;
  const host = normalizeHost(authority);
  const protocol =
    (typeof forwardedProto === 'string' && forwardedProto.split(',').at(headerIndex)?.trim()) ||
    'http';

  const urlHost = host.includes(':') ? `[${host}]` : host || 'localhost';
  const parsedUrl = new URL(req.url ?? '/', `${protocol}://${urlHost}`);
  let cachedBody: Promise<Buffer<ArrayBuffer>> | undefined;
  let cachedText: string | undefined;
  let cachedForm: Promise<FormData> | undefined;
  const enhanced = Object.assign(req, { id }) as RequestWithBodyLimit;
  Object.defineProperty(enhanced, bodyLimitKey, { writable: true });
  Object.defineProperty(enhanced, defaultBodyLimitKey, { value: maxBodyBytes });
  Object.defineProperty(enhanced, requestAuthorityKey, { value: { authority, protocol } });
  enhanced.ip = trustedProxy === false ? peer : extractForwardedIp(req, trustedProxy, peer);
  enhanced.host = host;
  enhanced.isDefaultHost = false;
  enhanced.path = parsedUrl.pathname;
  enhanced.params = {};
  enhanced.query = parseQuery(parsedUrl.searchParams);

  async function getBody(): Promise<Buffer<ArrayBuffer>> {
    const limit = enhanced[bodyLimitKey];
    const maxBytes = (typeof limit === 'function' ? limit() : limit) ?? maxBodyBytes;
    cachedBody ??= readRawBody(req, maxBytes);
    const body = await cachedBody;
    if (body.length > maxBytes) throw new RequestBodyError(413, 'Payload Too Large');
    return body;
  }

  enhanced.text = async () => {
    const body = await getBody();
    return (cachedText ??= body.toString('utf8'));
  };

  enhanced.json = async <T = unknown>(): Promise<T> => {
    const raw = await enhanced.text();

    if (!raw) return {} as T;

    return JSON.parse(raw) as T;
  };

  enhanced.formData = async () => {
    const body = await getBody();
    if (cachedForm) return cachedForm;

    const contentType = req.headers['content-type'] ?? '';
    const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase();
    if (mediaType !== 'multipart/form-data' && mediaType !== 'application/x-www-form-urlencoded') {
      throw new RequestBodyError(415, 'Unsupported Media Type');
    }

    return (cachedForm = parseFormData(body, contentType));
  };

  enhanced.files = async (field) => {
    const form = await enhanced.formData();
    return form.getAll(field).filter((value) => typeof value !== 'string');
  };

  enhanced.file = async (field) => (await enhanced.files(field))[0];

  return enhanced;
}

export function enhanceResponse(res: ServerResponse): MinahasaResponse {
  const enhanced = res as MinahasaResponse;

  enhanced.status = (code: number): MinahasaResponse => {
    res.statusCode = code;

    return enhanced;
  };

  enhanced.json = (data: unknown): void => {
    if (res.writableEnded) return;
    if (!res.hasHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }

    res.end(JSON.stringify(data));
  };

  enhanced.send = (body: string | Buffer | Record<string, unknown>): void => {
    if (res.writableEnded) return;
    if (typeof body === 'object' && !Buffer.isBuffer(body)) {
      enhanced.json(body);

      return;
    }

    if (!res.hasHeader('Content-Type')) {
      res.setHeader(
        'Content-Type',
        Buffer.isBuffer(body) ? 'application/octet-stream' : 'text/plain; charset=utf-8',
      );
    }

    res.end(body);
  };

  enhanced.sendFile = (source, options) => sendFile(res, source, 'inline', options);
  enhanced.download = (source, options) => sendFile(res, source, 'attachment', options);

  return enhanced;
}

export function endJSON(response: MinahasaResponse, json: string): void {
  if (!response.hasHeader('Content-Type')) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
  }

  response.end(json);
}
