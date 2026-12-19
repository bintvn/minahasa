---
description: Mount native WebSocket connections and validated JSON messages on Minahasa virtual hosts.
---

# Minahasa.js WebSocket (ws) Plugin

The adapter mounts a native WebSocket server on an application, virtual host, or router. Install `ws@8.23.3` alongside the adapter. For a single application, omit the host plugin and mount with `app.realtime()`. For Minahasa 0.0.12 use the [archived guide](/v0.0.12/guide/plugins/ws.md).

Run the following command once these versions are available on npm. See [Repository Examples](../examples.md#installation-from-package-archives) for local verification.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.13 "@minahasa.js/virtual-host@0.0.0" "@minahasa.js/ws@0.0.1" ws@8.23.3
```

For TypeScript projects, install the type declarations for the native WebSocket callbacks.

```sh
npm install --save-dev --save-exact @types/ws@8.18.2
```

## Mount a WebSocket endpoint

```ts [src/minahasa.ts]
import { ws } from '@minahasa.js/ws';
import { defineApp } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';

const host = new VirtualHost({ default: true, openapi: true });
const echo = ws((socket, request, server) => {
  console.log(request.params.room, server.clients.size);
  socket.on('message', (data, isBinary) => {
    socket.send(data, { binary: isBinary });
  });
});

host.realtime('/echo/:room', echo);
export default defineApp({ vhosts: { host } });
```

Connect with `new WebSocket('ws://localhost:3000/echo/demo')`. The callback receives the native `ws` socket, the Minahasa request, and the mount's `WebSocketServer`. Path parameters are available on `request.params`. All room values on the same pattern share one server; authorize and group clients in your application.

An ordinary HTTP GET can share the path. Register authentication and Origin checks with `host.use()` before the realtime mount. A router can also register `router.realtime(path, echo)`; its effective path includes the router prefix.

## Validate JSON messages

Install a Standard Schema validator such as `zod`, then use the object form instead of the native callback:

```ts
import { ws } from '@minahasa.js/ws';
import { z } from 'zod';

const message = z.object({ text: z.string().min(1) });
const echo = ws({
  schema: { incoming: message, outgoing: message },
  asyncapi: { channelId: 'echo' },
  onMessage(value, { request, send }) {
    console.log(request.params.room);
    return send(value);
  },
});
```

Mount this definition as in the previous example and enable `asyncapi: true` on the host to publish the message contract. Both schemas are required in managed mode. Incoming JSON is validated before `onMessage`; `send()` validates and serializes outgoing values. Messages are processed in order per connection. Binary frames, invalid JSON, and invalid messages close the connection. Managed mode defaults to a 64 KiB maximum payload and bounds queued and buffered data.

## Options and documentation

| Field       | Behavior                                                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `handler`   | Native connection callback; use instead of `onMessage`.                                                                     |
| `schema`    | Incoming and outgoing schemas. In native mode they describe messages; the handler remains responsible for validation.       |
| `onMessage` | Managed JSON callback; requires both schemas and cannot be combined with `handler`.                                         |
| `options`   | Native `ws` server options such as `maxPayload`. Minahasa owns `host`, `port`, `backlog`, `server`, `noServer`, and `path`. |
| `openapi`   | Handshake operation metadata, or `false` to omit it from OpenAPI.                                                           |
| `asyncapi`  | Channel metadata, or `false` to omit it from AsyncAPI. Convertible schemas provide message payloads.                        |

The host owns each mounted server. `host.getRealtime(echo, '/echo/:room')` returns the active server after `listen()` or the `ready` event; look it up again after reload. Connections close when the mount is removed, the host stops, or the application reloads or shuts down. Clients should reconnect after a reload.

See [WebSocket, Socket.IO, and AsyncAPI](../realtime.md) for lifecycle, specification generation, and deployment guidance.
