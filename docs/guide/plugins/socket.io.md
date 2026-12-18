---
description: Mount Socket.IO namespaces and document event contracts on Minahasa virtual hosts.
---

# Minahasa.js Socket.IO Plugin

Install `@minahasa.js/socket.io` to mount [Socket.IO](https://socket.io/) on a virtual host or router. The adapter requires Minahasa `^0.0.12`; use local builds while this version is unreleased. Install `socket.io-client` in the client application.

```sh
npm install @minahasa.js/socket.io
```

## Mount a Socket.IO endpoint

```ts [src/minahasa.ts]
import { socketIO } from '@minahasa.js/socket.io';
import { defineApp, VirtualHost } from 'minahasa';

const host = new VirtualHost({ default: true, openapi: true });
const chat = socketIO((io) => {
  io.of('/chat').on('connection', (socket) => {
    socket.on('chat:send', (text: unknown) => {
      if (typeof text === 'string') socket.emit('chat:received', text);
    });
  });
});

host.realtime('/live', chat);
export default defineApp({ vhosts: { host } });
```

Connect using `io('http://localhost:3000/chat', { path: '/live' })` from `socket.io-client`. The URL selects the namespace; `path` selects the Engine.IO endpoint. A router mount adds its prefix to this path. Each mount has its own server and session state.

The default transports are polling and WebSocket. Use a static mount path and avoid overlapping GET or POST routes when polling is enabled. Place authentication and Origin checks in middleware before the mount so they cover polling and upgrades.

## Declare event contracts

Install a Standard Schema provider such as `zod`. Replace the callback definition above with:

```ts
import { socketIO } from '@minahasa.js/socket.io';
import { z } from 'zod';

const message = z.object({ text: z.string().min(1) });
const chat = socketIO({
  asyncapi: { channelId: 'chat' },
  namespaces: {
    '/chat': { receive: { 'chat:send': message }, send: { 'chat:received': message } },
  },
  setup(io) {
    const channel = io.of('/chat');
    channel.on('connection', (socket) => {
      socket.on('chat:send', (data) => {
        const result = message.safeParse(data);
        if (result.success) channel.emit('chat:received', result.data);
      });
    });
  },
});
```

Enable `asyncapi: true` on the host to publish the contract. `receive` and `send` are from the server's perspective. Namespace schemas provide event types and documentation; they do **not** validate messages at runtime, so validate untrusted input in the handler. Plain JSON Schema can also describe an event, with an `unknown` TypeScript payload.

## Options and deployment

| Field        | Behavior                                                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `setup`      | Configure the native Socket.IO server and namespaces for this mount.                                                                       |
| `namespaces` | Declare namespace event schemas for typing and AsyncAPI.                                                                                   |
| `options`    | Supported Socket.IO and Engine.IO options. `transports` accepts a nonempty list of `polling` and/or `websocket`; the default enables both. |
| `openapi`    | Transport GET metadata, with optional `pollingPost` and `preflight` metadata; use `false` to omit the mount.                               |
| `asyncapi`   | Event channel metadata, or `false` to omit the mount.                                                                                      |

Minahasa owns the transport path and options including `path`, `addTrailingSlash`, `serveClient`, `wsEngine`, and `allowEIO3`. Supply the client separately. The adapter supports Engine.IO protocol version 4.

`host.getRealtime(chat, '/live')` returns the active server after `listen()` or the `ready` event. Look it up again after reload. With polling and multiple workers, route requests for a session to the worker that owns it; cross-worker broadcasts also need a suitable Socket.IO adapter. Configure clients to reconnect when mounts are replaced.

See [WebSocket, Socket.IO, and AsyncAPI](../realtime.md) for specification generation, lifecycle, and deployment guidance.
