import { randomUUID } from 'node:crypto';
import {
  request as requestHttp,
  type Agent as HttpAgent,
  type IncomingMessage,
  type OutgoingHttpHeaders,
} from 'node:http';
import { request as requestHttps, type Agent as HttpsAgent } from 'node:https';
import { isIP } from 'node:net';
import { Readable, Transform, type Duplex } from 'node:stream';
import { finished } from 'node:stream/promises';
import { getDefaultBodyLimit, getRequestOrigin, validateBodyLimit } from '../http.js';
import { responseAllowsBody } from '../route-schema.js';
import type { MinahasaRequest, MinahasaResponse, RequestHandler } from '../types.js';
import { getWebSocketHead, isWebSocketUpgrade, pipeWebSocket } from '../websocket-upgrade.js';

export type ProxyOptions = {
  /** Forward WebSocket upgrades through this mount. Defaults to false. */
  ws?: boolean;
  /** Shared HTTP or HTTPS agent controlling upstream connection limits. */
  agent?: HttpAgent | HttpsAgent;
  /** Continue the Minahasa pipeline if this returns false. */
  filter?: (request: MinahasaRequest) => boolean | Promise<boolean>;
  /** Remove the matched path prefix, including its router mount. Defaults to false. */
  stripPrefix?: boolean;
  /** Rewrite the encoded pathname after stripping the prefix. The original query is retained. */
  rewritePath?: (pathname: string, request: MinahasaRequest) => string | Promise<string>;
  /** Time to receive upstream headers and upstream socket idle timeout, in ms. Defaults to 30 s. */
  timeoutMs?: number;
  /** Maximum request body size. Defaults to the application's maxBodyBytes. */
  maxBodyBytes?: number;
};

const proxyPrefixKey = Symbol.for('minahasa.request.proxyPrefix');
type RoutedRequest = MinahasaRequest & { [proxyPrefixKey]?: string | undefined };

export function setProxyPrefix(request: MinahasaRequest, prefix: string | undefined) {
  const routed = request as RoutedRequest;
  const previous = routed[proxyPrefixKey];
  routed[proxyPrefixKey] = prefix;
  return previous;
}

const connectionHeaders = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

function endToEndHeaders(headers: IncomingMessage['headers']): OutgoingHttpHeaders {
  const connection = new Set(
    headers.connection?.split(',').map((name) => name.trim().toLowerCase()),
  );
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name, value]) =>
        value !== undefined && !connection.has(name) && !connectionHeaders.includes(name),
    ),
  );
}

function makeRequestHeaders(request: MinahasaRequest, target: URL): OutgoingHttpHeaders {
  const headers = endToEndHeaders(request.headers);
  for (const name of Object.keys(headers)) {
    if (name === 'forwarded' || name === 'x-real-ip' || name.startsWith('x-forwarded-')) {
      delete headers[name];
    }
  }

  // The inbound HTTP server handles Expect, and Node frames the outbound request.
  delete headers.expect;
  headers.host = target.host;
  headers['x-request-id'] = request.id;
  if (isIP(request.ip)) headers['x-forwarded-for'] = request.ip;
  const origin = getRequestOrigin(request);
  if (origin) {
    const incoming = new URL(origin);
    headers['x-forwarded-host'] = incoming.host;
    headers['x-forwarded-proto'] = incoming.protocol.slice(0, -1);
  }
  return headers;
}

function makeResponseHeaders(
  upstream: IncomingMessage,
  response: MinahasaResponse,
): OutgoingHttpHeaders {
  const headers = endToEndHeaders(upstream.headers);
  if (response.hasHeader('x-request-id')) delete headers['x-request-id'];

  const localCookies = response.getHeader('set-cookie');
  const upstreamCookies = headers['set-cookie'];
  if (localCookies !== undefined && upstreamCookies !== undefined) {
    const cookies = Array.isArray(localCookies) ? localCookies : [String(localCookies)];
    headers['set-cookie'] = cookies.concat(upstreamCookies);
  }

  const localVary = response.getHeader('vary');
  const upstreamVary = headers.vary;
  if (localVary !== undefined && upstreamVary !== undefined) {
    const fields = new Set(
      [localVary, upstreamVary]
        .join(',')
        .split(',')
        .map((name) => name.trim().toLowerCase()),
    );
    headers.vary = fields.has('*') ? '*' : [...fields].join(', ');
  }
  return headers;
}

function sendProxyError(
  request: MinahasaRequest,
  response: MinahasaResponse,
  status: number,
  message: string,
): void {
  if (response.destroyed || response.writableEnded) return;
  if (response.headersSent) {
    response.destroy();
    return;
  }
  if (!request.complete) response.shouldKeepAlive = false;
  response.removeHeader('Content-Length');
  response.removeHeader('Content-Encoding');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.status(status).json({ error: message });
}

async function forward(
  request: MinahasaRequest,
  response: MinahasaResponse,
  target: URL,
  path: string,
  headers: OutgoingHttpHeaders,
  timeoutMs: number,
  bodyLimit: number | undefined,
  webSocketHead: Buffer | undefined,
  agent: HttpAgent | HttpsAgent | undefined,
): Promise<void> {
  const send = target.protocol === 'https:' ? requestHttps : requestHttp;
  const upstream = send(target, { method: request.method, path, headers, agent });
  let incoming: IncomingMessage | undefined;
  let upload: Transform | undefined;
  let failed = false;
  let upgraded = false;
  let upgradedSocket: Duplex | undefined;

  function stopUpload() {
    upstream.off('socket', startUpload);
    if (!upload) return;
    request.unpipe(upload);
    upload.unpipe(upstream);
    upload.destroy();
    upload = undefined;
  }

  function startUpload() {
    if (bodyLimit === undefined || failed || response.destroyed || response.writableEnded) return;

    let received = 0;
    upload = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length;
        if (received > bodyLimit) {
          callback(new Error('Payload Too Large'));
          return;
        }
        callback(null, chunk);
      },
    });
    upload.on('error', () => fail(413, 'Payload Too Large'));
    request.pipe(upload).pipe(upstream);
  }

  function fail(status: number, message: string) {
    if (failed || response.destroyed || response.writableEnded) return;
    failed = true;
    stopUpload();
    upstream.destroy();
    incoming?.destroy();
    sendProxyError(request, response, status, message);
  }

  const onTimeout = () => fail(504, 'Gateway Timeout');
  const onUpstreamError = () => fail(502, 'Bad Gateway');
  const onClientError = () => response.destroy();
  const headerDeadline = setTimeout(onTimeout, timeoutMs);
  upstream.setTimeout(timeoutMs, onTimeout);
  upstream.on('error', onUpstreamError);
  upstream.on('upgrade', (message, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (
      !webSocketHead ||
      failed ||
      response.destroyed ||
      message.statusCode !== 101 ||
      !isWebSocketUpgrade(message)
    ) {
      socket.destroy();
      onUpstreamError();
      return;
    }

    clearTimeout(headerDeadline);
    upgradedSocket = socket;
    socket.setTimeout(0);
    const headers = makeResponseHeaders(message, response);
    headers.connection = 'Upgrade';
    headers.upgrade = 'websocket';
    delete headers['content-length'];
    for (const name of ['content-length', 'transfer-encoding', 'trailer']) {
      if (response.hasHeader(name)) response.removeHeader(name);
    }
    try {
      response.writeHead(101, headers);
      response.end(() => pipeWebSocket(request.socket, socket, webSocketHead, head));
      upgraded = true;
    } catch {
      socket.destroy();
      onUpstreamError();
    }
  });
  upstream.on('response', (message) => {
    clearTimeout(headerDeadline);
    incoming = message;
    message.on('error', onUpstreamError);
    if (failed || response.destroyed) {
      message.destroy();
      return;
    }
    if (!request.complete) response.shouldKeepAlive = false;
    try {
      const status = message.statusCode ?? 502;
      const headers = makeResponseHeaders(message, response);
      if (response.hasHeader('Content-Length')) response.removeHeader('Content-Length');
      if (response.hasHeader('Trailer')) response.removeHeader('Trailer');
      if (response.hasHeader('Transfer-Encoding')) {
        response.removeHeader('Transfer-Encoding');
        if (
          headers['content-length'] === undefined &&
          request.httpVersion === '1.1' &&
          responseAllowsBody(request.method, status)
        ) {
          headers['transfer-encoding'] = 'chunked';
        }
      }
      response.writeHead(status, headers);
      message.pipe(response);
    } catch {
      onUpstreamError();
    }
  });

  const done = finished(response, { cleanup: true });
  request.on('error', onClientError);
  if (bodyLimit === undefined) {
    upstream.end();
  } else if (upstream.socket) {
    startUpload();
  } else {
    // Keep backpressure on incoming uploads while the upstream agent queues them.
    upstream.once('socket', startUpload);
  }

  try {
    await done;
  } catch {
    // A downstream disconnect is already reflected in the server response.
  } finally {
    clearTimeout(headerDeadline);
    request.off('error', onClientError);
    stopUpload();
    if (
      !response.writableFinished ||
      (!upgraded && (!upstream.writableFinished || !incoming?.complete))
    ) {
      upstream.destroy();
      incoming?.destroy();
      upgradedSocket?.destroy();
    }
  }
}

function validPath(path: string): boolean {
  return path.startsWith('/') && !/[\x00-\x20\x7f-\uffff?#\\]/.test(path);
}

export function proxy(target: string | URL, options: ProxyOptions = {}): RequestHandler {
  const destination = new URL(target);
  if (
    (destination.protocol !== 'http:' && destination.protocol !== 'https:') ||
    destination.href !== destination.origin + '/'
  ) {
    throw new TypeError('Proxy target must be an HTTP or HTTPS origin.');
  }

  const { ws, filter, stripPrefix, rewritePath, timeoutMs = 30_000, maxBodyBytes } = options;
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
    throw new RangeError('Proxy timeoutMs must be an integer between 1 and 2147483647.');
  }
  if (maxBodyBytes !== undefined) validateBodyLimit(maxBodyBytes);
  const proxyId = 'minahasa-' + randomUUID();

  return async (request, response, next) => {
    const webSocketHead = getWebSocketHead(request);
    if (webSocketHead && ws !== true) {
      next();
      return;
    }
    const shouldProxy = filter === undefined || (await filter(request));
    if (response.destroyed || response.writableEnded) return;
    if (!shouldProxy) {
      next();
      return;
    }
    if (response.headersSent) throw new Error('Proxy middleware requires unsent response headers.');

    const rawUrl = request.url ?? '/';
    const queryStart = rawUrl.indexOf('?');
    const query = queryStart === -1 ? '' : rawUrl.slice(queryStart);
    let pathname = queryStart === -1 ? rawUrl : rawUrl.slice(0, queryStart);
    const prefix = stripPrefix ? (request as RoutedRequest)[proxyPrefixKey] : undefined;

    if (
      !validPath(pathname) ||
      pathname.startsWith('//') ||
      pathname !== request.path ||
      /[\x00-\x20\x7f-\uffff#]/.test(query) ||
      (prefix && pathname !== prefix && !pathname.startsWith(prefix + '/'))
    ) {
      sendProxyError(request, response, 400, 'Invalid Proxy Request Target');
      return;
    }
    if (prefix) pathname = pathname.slice(prefix.length) || '/';
    if (rewritePath) pathname = await rewritePath(pathname, request);
    if (response.destroyed || response.writableEnded) return;
    if (!validPath(pathname))
      throw new TypeError('Proxy rewritePath must return an encoded pathname.');

    const transferEncoding = request.headers['transfer-encoding'];
    if (transferEncoding !== undefined && transferEncoding.toLowerCase() !== 'chunked') {
      sendProxyError(request, response, 501, 'Unsupported Transfer Encoding');
      return;
    }
    const contentLength = Number(request.headers['content-length'] ?? 0);
    const bodyLimit =
      contentLength > 0 || transferEncoding !== undefined
        ? (maxBodyBytes ?? getDefaultBodyLimit(request))
        : undefined;
    if (bodyLimit !== undefined && contentLength > bodyLimit) {
      sendProxyError(request, response, 413, 'Payload Too Large');
      return;
    }
    if (
      bodyLimit !== undefined &&
      (Readable.isDisturbed(request) || request.readableFlowing || request.readableEncoding)
    ) {
      throw new Error(
        'Proxy middleware must run before middleware that reads or decodes the body.',
      );
    }

    const headers = makeRequestHeaders(request, destination);
    if (webSocketHead) {
      headers.connection = 'Upgrade';
      headers.upgrade = 'websocket';
      if (request.headers.origin) headers.origin = request.headers.origin;
    }
    if (bodyLimit !== undefined && headers['content-length'] === undefined) {
      headers['transfer-encoding'] = 'chunked';
    }
    const via = request.headers.via?.split(',') ?? [];
    if (via.some((entry) => entry.trim().split(/\s+/)[1] === proxyId)) {
      sendProxyError(request, response, 502, 'Proxy Loop Detected');
      return;
    }
    headers.via = [headers.via, request.httpVersion + ' ' + proxyId].filter(Boolean).join(', ');

    const maxForwards = headers['max-forwards'];
    if (
      (request.method === 'OPTIONS' || request.method === 'TRACE') &&
      typeof maxForwards === 'string' &&
      /^\d+$/.test(maxForwards)
    ) {
      const remaining = Number(maxForwards);
      if (remaining === 0) {
        if (!request.complete) response.shouldKeepAlive = false;
        if (request.method === 'TRACE') sendProxyError(request, response, 501, 'Not Implemented');
        else response.status(204).end();
        return;
      }
      headers['max-forwards'] = String(Math.min(remaining - 1, 255));
    }

    await forward(
      request,
      response,
      destination,
      pathname + query,
      headers,
      timeoutMs,
      bodyLimit,
      webSocketHead,
      options.agent,
    );
  };
}
