import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RequestEndEvent, RequestEndHook } from './types.js';

type RequestMatch = {
  match: RequestEndEvent['match'];
  route: string | null;
  virtualHost: string | null;
};

const matches = new WeakMap<IncomingMessage, RequestMatch>();

export function setRequestMatch(
  request: IncomingMessage,
  match: RequestEndEvent['match'],
  route: string | null = null,
): void {
  const current = matches.get(request);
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
  matches.set(request, match);

  function report(reason: RequestEndEvent['reason']): void {
    response.off('finish', onFinish);
    response.off('close', onClose);
    matches.delete(request);

    const event: RequestEndEvent = {
      ...match,
      requestId,
      method,
      statusCode: response.headersSent ? response.statusCode : null,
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
  response.once('finish', onFinish);
  response.once('close', onClose);
  return match;
}
