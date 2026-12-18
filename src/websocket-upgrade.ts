import type { IncomingMessage } from 'node:http';
import type { RealtimeUpgradeContext } from './realtime/types.js';
import type { MinahasaRequest, MinahasaResponse } from './types.js';
import { reportUpgrade } from './request-observation.js';

// Routers and the server may load through different package entry points.
const webSocketHeadKey = Symbol.for('minahasa.request.webSocketHead');
const claimKey = Symbol.for('minahasa.request.webSocketClaim');
type UpgradeRequest = IncomingMessage & {
  [webSocketHeadKey]?: Buffer;
  [claimKey]?: (() => void) | true;
};

export function offerWebSocket(request: IncomingMessage, detach: () => void): void {
  (request as UpgradeRequest)[claimKey] = detach;
}

export function isWebSocketClaimed(request: IncomingMessage): boolean {
  return (request as UpgradeRequest)[claimKey] === true;
}

export async function dispatchRealtimeUpgrade(
  request: MinahasaRequest,
  response: MinahasaResponse,
  signal: AbortSignal,
  handle: (context: RealtimeUpgradeContext) => void | Promise<void>,
): Promise<void> {
  const raw = request as UpgradeRequest;
  const socket = request.socket;
  const head = getWebSocketHead(request);
  let finished = false;
  let claimed = false;
  const timer = setTimeout(() => socket.destroy(), 10_000).unref();
  let release!: () => void;
  const unavailable = new Promise<void>((resolve) => {
    release = resolve;
  });
  const onClose = () => {
    complete(null);
    release();
  };
  const onAbort = () => {
    if (!claimed) socket.destroy();
    release();
  };
  function complete(status: number | null): void {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    socket.off('close', onClose);
    if (claimed || socket.destroyed) reportUpgrade(request, status);
    if (claimed && status === 101) socket.resume();
  }
  socket.once('close', onClose);
  socket.once('close', release);
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    await Promise.race([
      handle({
        request,
        response,
        claim() {
          const detach = raw[claimKey];
          if (
            finished ||
            typeof detach !== 'function' ||
            !head ||
            socket.destroyed ||
            response.headersSent ||
            response.writableEnded ||
            response.socket !== socket
          )
            throw new Error('WebSocket upgrade is no longer available to claim.');
          const headers = response.getHeaders();
          const excluded = new Set([
            'connection',
            'upgrade',
            'keep-alive',
            'transfer-encoding',
            'content-length',
            'te',
            'trailer',
            'proxy-connection',
            'proxy-authenticate',
            'proxy-authorization',
            ...String(headers['connection'] ?? '')
              .toLowerCase()
              .split(',')
              .map((value) => value.trim()),
          ]);
          for (const key of Object.keys(headers)) {
            if (excluded.has(key) || key.startsWith('sec-websocket-')) delete headers[key];
          }
          detach();
          raw[claimKey] = true;
          claimed = true;
          return { socket, head, headers, complete };
        },
      }),
      unavailable,
    ]);
    if (!claimed && !response.writableEnded && !socket.destroyed)
      throw new Error('Realtime adapter returned without claiming or rejecting the upgrade.');
  } catch (error) {
    if (claimed) {
      complete(null);
      socket.destroy();
    }
    throw error;
  } finally {
    signal.removeEventListener('abort', onAbort);
    socket.off('close', release);
    if (!claimed && !socket.destroyed) complete(null);
  }
}

export function isWebSocketUpgrade(message: IncomingMessage): boolean {
  return message.headers.upgrade?.toLowerCase() === 'websocket';
}

export function setWebSocketHead(request: IncomingMessage, head: Buffer): void {
  (request as UpgradeRequest)[webSocketHeadKey] = head;
}

/** Get the bytes already read after a dispatched WebSocket upgrade request. */
export function getWebSocketHead(request: IncomingMessage): Buffer | undefined {
  return (request as UpgradeRequest)[webSocketHeadKey];
}
