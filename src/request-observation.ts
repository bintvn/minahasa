import { Server } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import type { RequestEndEvent, RequestEndHook } from './types.js';

type RequestMatch = {
  match: RequestEndEvent['match'];
  route: string | null;
  virtualHost: string | null;
};

// The application and router can load this module through different package entry points.
const requestMatchKey = Symbol.for('minahasa.request.match');
const upgradeReportKey = Symbol.for('minahasa.request.upgradeReport');
type ObservedRequest = IncomingMessage & {
  [requestMatchKey]?: RequestMatch;
  [upgradeReportKey]?: (status: number | null) => void;
};

export function reportUpgrade(request: IncomingMessage, status: number | null): void {
  (request as ObservedRequest)[upgradeReportKey]?.(status);
}

const receiving = new WeakMap<
  Socket,
  { request: IncomingMessage; response: ServerResponse; timedOut: boolean }
>();

export class ObservedServer extends Server {
  override emit(event: string | symbol, ...args: unknown[]): boolean {
    const handled = super.emit(event, ...args);
    // A clientError listener would suppress Node's automatic timeout response.
    if (!handled && event === 'clientError') {
      const [error, socket] = args as [NodeJS.ErrnoException, Socket];
      const current = receiving.get(socket);
      if (
        error.code === 'ERR_HTTP_REQUEST_TIMEOUT' &&
        socket.writable &&
        current?.response.socket === socket &&
        !current.request.complete &&
        !current.response.headersSent
      ) {
        current.timedOut = true;
      }
    }
    return handled;
  }
}

export function setRequestMatch(
  request: IncomingMessage,
  match: RequestEndEvent['match'],
  route: string | null = null,
): void {
  const current = (request as ObservedRequest)[requestMatchKey];
  if (current) {
    current.match = match;
    current.route = route;
  }
}

export function observeRequest(
  request: IncomingMessage,
  response: ServerResponse,
  requestId: string,
  hook: RequestEndHook,
): RequestMatch {
  const started = performance.now();
  const method = request.method ?? 'GET';
  const match: RequestMatch = { match: 'unmatched', route: null, virtualHost: null };
  Object.defineProperty(request, requestMatchKey, { value: match, configurable: true });
  const socket = request.socket;
  const incoming = { request, response, timedOut: false };
  receiving.set(socket, incoming);

  function report(
    reason: RequestEndEvent['reason'],
    statusCode = incoming.timedOut ? 408 : response.headersSent ? response.statusCode : null,
  ): void {
    response.off('finish', onFinish);
    response.off('close', onClose);
    delete (request as ObservedRequest)[requestMatchKey];
    delete (request as ObservedRequest)[upgradeReportKey];
    if (receiving.get(socket) === incoming) receiving.delete(socket);

    const event: RequestEndEvent = {
      ...match,
      requestId,
      method,
      statusCode,
      durationMs: performance.now() - started,
      reason,
    };
    // A logger failure must never interfere with request handling.
    void Promise.resolve()
      .then(() => hook(event))
      .catch(() => {});
  }

  const onFinish = () => report('finished');
  const onClose = () => report('aborted');
  (request as ObservedRequest)[upgradeReportKey] = (status) =>
    report(status === null ? 'aborted' : 'finished', status);
  response.once('finish', onFinish);
  response.once('close', onClose);
  return match;
}
