import type { IncomingMessage } from 'node:http';

// Routers and the server may load through different package entry points.
const webSocketHeadKey = Symbol.for('minahasa.request.webSocketHead');
type UpgradeRequest = IncomingMessage & { [webSocketHeadKey]?: Buffer };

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
