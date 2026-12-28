import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { sendFile } from './file-response.js';
import type {
  MinahasaRequest,
  MinahasaResponse,
  TrustProxy,
  SSEEventOptions,
  SSEResponse,
} from './types.js';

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

    enhanced.sse = () => createSSEResponse(res);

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

function formatSSEEvent(data: unknown, options?: SSEEventOptions): string {
  let lines = '';

  if (options?.event !== undefined) {
    if (/[\r\n]/.test(options.event)) {
      throw new TypeError('SSE event name cannot contain line breaks.');
    }
    lines += `event: ${options.event}\n`;
  }

  if (options?.id !== undefined) {
    if (/[\r\n\0]/.test(options.id)) {
      throw new TypeError('SSE event id cannot contain line breaks or NUL characters.');
    }
    lines += `id: ${options.id}\n`;
  }

  if (options?.retry !== undefined) {
    if (!Number.isSafeInteger(options.retry) || options.retry < 0) {
      throw new RangeError('SSE retry must be a non-negative safe integer.');
    }
    lines += `retry: ${options.retry}\n`;
  }

  const serialized = JSON.stringify(data);
  if (serialized === undefined) {
    throw new TypeError('SSE data must be JSON-serializable.');
  }

  return `${lines}data: ${serialized}\n\n`;
}

function writeSSEChunk(res: ServerResponse, chunk: string): Promise<void> {
  if (res.writableEnded || res.destroyed) return Promise.resolve();
  if (res.write(chunk, 'utf8')) return Promise.resolve();

  return new Promise<void>((resolve) => {
    const done = () => {
      res.off('drain', done);
      res.off('close', done);
      res.off('error', done);
      resolve();
    };
    res.once('drain', done);
    res.once('close', done);
    res.once('error', done);
  });
}

export function createSSEResponse<T = unknown>(
  res: ServerResponse,
  statusCode?: number,
  options?: {
    validate?: (data: unknown) => Promise<unknown>;
    onPending?: (task: Promise<void>) => void;
    onError?: (cause: unknown) => Error;
  },
): SSEResponse<T> {
  if (res.headersSent || res.writableEnded) {
    throw new Error('Response already committed.');
  }

  if (statusCode !== undefined) res.statusCode = statusCode;
  if (!res.hasHeader('Content-Type')) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  }
  if (!res.hasHeader('Cache-Control')) {
    res.setHeader('Cache-Control', 'no-cache, no-transform');
  }
  if (!res.hasHeader('X-Accel-Buffering')) {
    res.setHeader('X-Accel-Buffering', 'no');
  }
  if ((res.req ? res.req.httpVersionMajor : 1) < 2 && !res.hasHeader('Connection')) {
    res.setHeader('Connection', 'keep-alive');
  }
  res.flushHeaders();

  const controller = new AbortController();
  const listeners = new Set<() => void>();
  let closed = res.destroyed || res.writableEnded;
  let closing = closed;
  let inFlight = 0;
  let tail: Promise<void> = Promise.resolve();

  const notifyClose = () => {
    if (closed) return;
    closed = true;
    closing = true;
    res.off('close', notifyClose);
    res.off('finish', notifyClose);
    controller.abort();
    for (const listener of [...listeners]) listener();
    listeners.clear();
  };

  if (closed) {
    controller.abort();
  } else {
    res.once('close', notifyClose);
    res.once('finish', notifyClose);
  }

  return {
    get closed() {
      return closed;
    },
    get signal() {
      return controller.signal;
    },
    send(data: T, eventOptions?: SSEEventOptions): Promise<void> {
      if (closed || closing) return Promise.resolve();

      const event = eventOptions?.event;
      const id = eventOptions?.id;
      const retry = eventOptions?.retry;

      if (event !== undefined && /[\r\n]/.test(event)) {
        return Promise.reject(new TypeError('SSE event name cannot contain line breaks.'));
      }
      if (id !== undefined && /[\r\n\0]/.test(id)) {
        return Promise.reject(
          new TypeError('SSE event id cannot contain line breaks or NUL characters.'),
        );
      }
      if (retry !== undefined && (!Number.isSafeInteger(retry) || retry < 0)) {
        return Promise.reject(new RangeError('SSE retry must be a non-negative safe integer.'));
      }

      const metadata: SSEEventOptions = {
        ...(event === undefined ? {} : { event }),
        ...(id === undefined ? {} : { id }),
        ...(retry === undefined ? {} : { retry }),
      };

      inFlight++;
      const run = tail.then(async () => {
        try {
          if (closed) return;
          const value = options?.validate ? await options.validate(data) : data;
          if (closed) return;
          await writeSSEChunk(res, formatSSEEvent(value, metadata));
        } catch (cause) {
          throw options?.onError ? options.onError(cause) : cause;
        } finally {
          inFlight--;
        }
      });

      tail = run.catch(() => {});
      options?.onPending?.(tail);
      return run;
    },
    comment(text: string): void {
      if (closed || closing || res.writableEnded || res.destroyed) return;
      const chunk = `${text
        .split(/\r\n|\r|\n/)
        .map((line) => (line ? `: ${line}` : ':'))
        .join('\n')}\n\n`;
      res.write(chunk, 'utf8');
    },
    close(): void {
      if (closed || closing) return;
      closing = true;
      if (inFlight === 0) {
        if (!res.writableEnded && !res.destroyed) res.end();
        return;
      }
      void tail.then(() => {
        if (!res.writableEnded && !res.destroyed) res.end();
      });
    },
    onClose(listener: () => void): () => void {
      if (closed) {
        listener();
        return () => {};
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
