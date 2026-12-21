---
description: Mount WebSocket and Socket.IO adapters on virtual hosts, document transport and messages, and keep sessions isolated across hosts.
---

# WebSocket, Socket.IO, and AsyncAPI

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

Use `app.realtime(path, adapter)`, `VirtualHost.realtime(path, adapter)`, or `Router.realtime(path, adapter)` to mount realtime endpoints on the HTTP listener. Each enabled mount has its own engine. Two virtual hosts can use the same path with different adapters or mount the same router with separate connection state. Aliases of one virtual host share its mounts.

The realtime adapters are separate packages. The commands below use exact versions from npm once available. See [Repository Examples](./examples.md) for checkout and package archive setup.

For plugin-specific options and examples, see the [ws plugin guide](./plugins/ws.md) and [Socket.IO plugin guide](./plugins/socket.io.md).

## HTTP only

A single HTTP application needs only Minahasa. Save the entry as `src/minahasa.ts` and use the [Getting Started](./getting-started.md) setup.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14
```

```ts
import minahasa, { defineApp } from 'minahasa';

const app = minahasa({ openapi: true });
app.get('/', (_request, response) => {
  response.json({ status: 'ok' });
});

export default defineApp({ app });
```

## WebSocket

For the virtual host below, install the host plugin, the adapter, and `ws`. The callback receives the native WebSocket, the original Minahasa request, and the server for that mount. Register a route parameter when the handler needs to identify a room or resource.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14 "@minahasa.js/virtual-host@0.0.1" "@minahasa.js/ws@0.0.2" ws@8.23.3
```

For TypeScript projects, install the type declarations for the native WebSocket callbacks.

```sh
npm install --save-dev --save-exact @types/ws@8.18.2
```

```ts
import { ws } from '@minahasa.js/ws';
import { VirtualHost } from '@minahasa.js/virtual-host';
import { defineApp } from 'minahasa';

const host = new VirtualHost({
  default: true,
  openapi: true,
  asyncapi: { includeUndocumented: true },
});

host.realtime(
  '/echo/:room',
  ws((socket, request) => {
    console.log(request.params.room);
    socket.on('message', (data, isBinary) => {
      socket.send(data, { binary: isBinary });
    });
  }),
);

export default defineApp({ vhosts: { host } });
```

Connect with `new WebSocket('ws://localhost:3000/echo/demo')`. A regular HTTP GET and a WebSocket upgrade can share a path. Each value of `:room` uses the same engine for the pattern. Authorize the room and group clients yourself before broadcasting room-specific data.

For JSON messages, use `ws({ schema: { incoming, outgoing }, onMessage })`. Incoming data is parsed and validated before `onMessage(value, { request, send })` runs. `send()` validates outgoing data. Enable AsyncAPI to include payload schemas from providers that support JSON Schema conversion. The native callback leaves message parsing and validation to the application.

## Socket.IO

For the virtual host below, install the host plugin, the adapter, and its Socket.IO and Engine.IO peers. Install `socket.io-client` separately in client applications.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14 "@minahasa.js/virtual-host@0.0.1" "@minahasa.js/socket.io@0.0.2" socket.io@4.8.4 engine.io@6.6.13
```

```ts
import { socketIO } from '@minahasa.js/socket.io';
import { VirtualHost } from '@minahasa.js/virtual-host';
import { defineApp } from 'minahasa';

const host = new VirtualHost({
  default: true,
  openapi: true,
  asyncapi: { includeUndocumented: true },
});

host.realtime(
  '/live',
  socketIO((io) => {
    const chat = io.of('/chat');
    chat.on('connection', (socket) => {
      socket.on('chat:send', (text: unknown) => {
        if (typeof text === 'string') chat.emit('chat:received', text);
      });
    });
  }),
);

export default defineApp({ vhosts: { host } });
```

Connect with `io('http://localhost:3000/chat', { path: '/live' })`. The URL selects the namespace and `path` selects the Engine.IO endpoint. The adapter defaults to polling with WebSocket upgrades. Use `options.transports` to choose polling or WebSocket only. Give polling a static path without an overlapping GET or POST route. Declare `namespaces` with `receive` and `send` event schemas for typing and AsyncAPI. Validate inputs in native event handlers.

## Shared router and two virtual hosts

The [realtime example](https://github.com/bintvn/minahasa/tree/main/example/realtime) mounts a single router on two virtual hosts at `/v1`. Each host serves a managed JSON WebSocket at `/v1/echo/:room` and Socket.IO at `/v1/socket.io`. If you add a catch-all Vite proxy, register it after the realtime mounts. A Socket.IO session or room on `one.test` stays on that host and its aliases.

Use `host.getRealtime(adapter, fullPattern)` when a service needs the engine for a mounted definition. Pass the effective pattern if the same definition is mounted more than once. Look it up again after a reload.

## OpenAPI and AsyncAPI

Enable `openapi` and `asyncapi` separately on each virtual host. By default they serve `/openapi.json` and `/asyncapi.json`, respectively. Set `asyncapi: { endpoint: '/contracts/asyncapi.json' }` to change the path. Register any catch-all proxy after the realtime mounts and exclude both specification paths from its filter so Minahasa can serve them.

OpenAPI covers upgrade and polling HTTP operations for the enabled transports. AsyncAPI 3.1.0 covers channels and messages. `receive` means the server receives the message. `send` means the server sends the message. Socket.IO transport and namespace details use Minahasa's extension alongside the standard fields. Use the Socket.IO client for those channels.

With `openapi: { includeUndocumented: false }` on the host, Socket.IO mounts appear only when the adapter declares `openapi: {}` or explicit OpenAPI metadata. With the default `includeUndocumented: true`, mounts without that declaration retain generated transport metadata. Adapter `openapi: false` always hides the mount from OpenAPI. These documentation options leave transport access enabled.

```sh
npx minahasa build
npx minahasa generate openapi
npx minahasa generate asyncapi
```

The CLI exports documents for an enabled single application or per enabled host without creating realtime engines. Both generators use `default.json` for a single application and the host-based naming rules described in the [OpenAPI CLI guide](./openapi-cli.md#output) for virtual hosts. Undeclared message contracts are omitted by default. Set `asyncapi.includeUndocumented: true` to include a minimal channel for an otherwise undocumented mount.

## Authorization and lifecycle

Register authentication and Origin checks with `.use()` before the mount so they cover upgrades and polling. Use secure `https://` and `wss://` URLs in production. Forward WebSocket upgrade headers through the reverse proxy and route Socket.IO polling requests to the worker that owns the session. The example uses one worker and keeps connection state in memory.

`getRealtime()` returns an active engine after `listen()` or the `ready` event. In CLI applications, `onStartup` runs before engines are created. `host.whenRealtimeReady()` waits for activation and cleanup scheduled by runtime route changes. Failed activations report through the Minahasa error listener and return HTTP 503 on the affected transport.

Disabling or deleting a router, stopping a host, or deleting it from the manager closes its mounted sessions. The dev CLI rebuilds engines after a reload or rollback. Configure clients to reconnect after the server replaces their sessions. See [Server Lifecycle & Events](./server-lifecycle.md) for shutdown and process hooks.
