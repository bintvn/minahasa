import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

// Routers and the server may load through different package entry points.
const webSocketHeadKey = Symbol.for('minahasa.request.webSocketHead');
type UpgradeRequest = IncomingMessage & { [webSocketHeadKey]?: Buffer };

export function isWebSocketUpgrade(message: IncomingMessage): boolean {
  return message.headers.upgrade?.toLowerCase() === 'websocket';
}

export function setWebSocketHead(request: IncomingMessage, head: Buffer): void {
  (request as UpgradeRequest)[webSocketHeadKey] = head;
}

export function getWebSocketHead(request: IncomingMessage): Buffer | undefined {
  return (request as UpgradeRequest)[webSocketHeadKey];
}

export function pipeWebSocket(
  client: Duplex,
  upstream: Duplex,
  clientHead: Buffer,
  upstreamHead: Buffer,
): void {
  if (client.destroyed || upstream.destroyed) {
    client.destroy();
    upstream.destroy();
    return;
  }
  client.once('close', () => upstream.destroy());
  upstream.once('close', () => client.destroy());
  if (clientHead.length) upstream.write(clientHead);
  if (upstreamHead.length) client.write(upstreamHead);
  client.pipe(upstream).pipe(client);
}
