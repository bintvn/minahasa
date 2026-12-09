import type { IncomingMessage, ServerResponse } from 'node:http';
import type { MinahasaRequest, MinahasaResponse } from './types.js';

export function extractHost(req: IncomingMessage, trustProxy = false): string {
  const forwardedHost = trustProxy ? req.headers['x-forwarded-host'] : undefined;
  const rawForwarded = Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost;
  const rawHost =
    typeof rawForwarded === 'string' && rawForwarded.trim().length > 0
      ? rawForwarded.split(',')[0]
      : req.headers.host;

  const host = rawHost?.trim().toLowerCase() ?? '';
  if (host.startsWith('[')) {
    const closingBracket = host.indexOf(']');
    if (closingBracket !== -1) return host.slice(1, closingBracket);
  }

  return host.split(':')[0]?.trimEnd() ?? '';
}

export function extractIp(req: IncomingMessage, trustProxy = false): string {
  if (trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];

    if (typeof forwarded === 'string' && forwarded.length > 0) {
      return forwarded.split(',')[0]?.trim() ?? '';
    }

    const realIp = req.headers['x-real-ip'];

    if (typeof realIp === 'string' && realIp.length > 0) {
      return realIp.trim();
    }
  }

  return req.socket.remoteAddress ?? '';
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

export class PayloadTooLargeError extends Error {
  constructor() {
    super('Payload Too Large');
  }
}

function readRawBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    if (req.readableEnded) {
      resolve('');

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
      resolve(Buffer.concat(chunks).toString('utf8'));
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

export function enhanceRequest(req: IncomingMessage, trustProxy = false): MinahasaRequest {
  const host = extractHost(req, trustProxy);
  const forwardedProto = trustProxy ? req.headers['x-forwarded-proto'] : undefined;
  const protocol =
    typeof forwardedProto === 'string' && forwardedProto.length > 0
      ? forwardedProto.split(',')[0]?.trim() || 'http'
      : 'http';

  const urlHost = host.includes(':') ? `[${host}]` : host || 'localhost';
  const parsedUrl = new URL(req.url ?? '/', `${protocol}://${urlHost}`);
  let cachedBody: Promise<string> | null = null;
  const enhanced = req as MinahasaRequest;
  enhanced.ip = extractIp(req, trustProxy);
  enhanced.host = host;
  enhanced.isDefaultHost = false;
  enhanced.path = parsedUrl.pathname;
  enhanced.params = {};
  enhanced.query = parseQuery(parsedUrl.searchParams);

  enhanced.text = () => {
    if (!cachedBody) {
      cachedBody = readRawBody(req);
    }

    return cachedBody;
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
