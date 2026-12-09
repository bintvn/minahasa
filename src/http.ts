import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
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

const payloadTooLarge = Symbol.for('minahasa.error.payloadTooLarge');

export class PayloadTooLargeError extends Error {
  readonly [payloadTooLarge] = true;

  constructor() {
    super('Payload Too Large');
  }
}

export function isPayloadTooLargeError(error: unknown): error is PayloadTooLargeError {
  return error instanceof Error && payloadTooLarge in error;
}

export function validateBodyLimit(maxBytes: number): void {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError('maxBodyBytes must be a non-negative safe integer.');
  }
}

// Keep the override on the request so both package entry points see the active route's limit.
const bodyLimitKey = Symbol.for('minahasa.request.bodyLimit');
type BodyLimit = number | (() => number | undefined);
type RequestWithBodyLimit = MinahasaRequest & { [bodyLimitKey]: BodyLimit | undefined };

export function setBodyLimit(request: MinahasaRequest, limit: BodyLimit | undefined): void {
  (request as RequestWithBodyLimit)[bodyLimitKey] = limit;
}

type RawBody = { text: string; bytes: number };

function readRawBody(req: IncomingMessage, maxBytes: number): Promise<RawBody> {
  return new Promise((resolve, reject) => {
    if (req.readableEnded) {
      resolve({ text: '', bytes: 0 });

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

        reject(new PayloadTooLargeError());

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
        resolve({ text: Buffer.concat(chunks, totalBytes).toString('utf8'), bytes: totalBytes });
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
  const host = normalizeHost(
    forwardedHost && forwardedHost.trim()
      ? forwardedHost.split(',').at(headerIndex)
      : req.headers.host,
  );
  const protocol =
    (typeof forwardedProto === 'string' && forwardedProto.split(',').at(headerIndex)?.trim()) ||
    'http';

  const urlHost = host.includes(':') ? `[${host}]` : host || 'localhost';
  const parsedUrl = new URL(req.url ?? '/', `${protocol}://${urlHost}`);
  let cachedBody: Promise<RawBody> | undefined;
  const enhanced = Object.assign(req, { id }) as RequestWithBodyLimit;
  Object.defineProperty(enhanced, bodyLimitKey, { writable: true });
  enhanced.ip = trustedProxy === false ? peer : extractForwardedIp(req, trustedProxy, peer);
  enhanced.host = host;
  enhanced.isDefaultHost = false;
  enhanced.path = parsedUrl.pathname;
  enhanced.params = {};
  enhanced.query = parseQuery(parsedUrl.searchParams);

  enhanced.text = async () => {
    const limit = enhanced[bodyLimitKey];
    const maxBytes = (typeof limit === 'function' ? limit() : limit) ?? maxBodyBytes;
    cachedBody ??= readRawBody(req, maxBytes);
    const body = await cachedBody;
    if (body.bytes > maxBytes) throw new PayloadTooLargeError();
    return body.text;
  };

  enhanced.json = async <T = unknown>(): Promise<T> => {
    const raw = await enhanced.text();

    if (!raw) return {} as T;

    return JSON.parse(raw) as T;
  };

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

  return enhanced;
}

export function endJSON(response: MinahasaResponse, json: string): void {
  if (!response.hasHeader('Content-Type')) {
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
  }

  response.end(json);
}
