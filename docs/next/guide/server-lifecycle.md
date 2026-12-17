---
description: Manage server startup, development reloads, lifecycle events, and graceful shutdown.
---

# Server Lifecycle & Events

`minahasa dev` loads the exported virtual hosts, starts a listener, and prints a banner when the listener is ready. It requires exactly one default host. A load or startup failure is reported to the terminal. When a watched file changes, the CLI reloads the hosts on the same listener. A replacement that fails to load or validate before the transition leaves the active hosts in place.

In single-process mode, on `SIGINT` or `SIGTERM`, `minahasa dev` stops the watcher first. Both `dev` and `start` then stop accepting new connections, wait for active HTTP responses and handlers, and await shutdown listeners. Both commands use the same internal bootstrap to load configuration, await application startup, and construct Minahasa. Production loads the compiled modules without a launcher. Run `minahasa build` again if an older build lacks the separate configuration module.

The `shutdown` event moved from before HTTP close to after HTTP close and handler completion. If an existing listener must run before draining, move that work into the code that initiates shutdown. Database cleanup belongs in the shutdown listener so active requests can finish their queries and transactions.

## Cluster applications

In cluster mode, application startup runs in each worker. The CLI primary manages worker creation, readiness, and bounded automatic replacement without importing the application entry point. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration) for restart limits and current restrictions.

Cluster stop currently terminates workers immediately. It does not yet provide the single-process draining and cleanup guarantees described below. Primary lifecycle hooks, coordinated graceful shutdown, and development cluster reload are planned separately.

## CLI applications

Use `defineApp()` in the entry point to register typed startup and shutdown callbacks for resources such as a database pool. The CLI awaits `onStartup()` before constructing `Minahasa`.

```ts
import { defineApp } from 'minahasa';
import db from './core/db.js';
import { localhost } from './vhost-manager.js';

export default defineApp({
  vhosts: { localhost },
  async onStartup() {
    await db.initialize();
  },
  async onShutdown() {
    if (db.isInitialized) await db.destroy();
  },
});
```

During dev reload, Minahasa waits for the previous hosts' handlers to finish before calling their `onShutdown()`. It then prints `Reloaded` and awaits the replacement's `onStartup()`. New requests receive HTTP 503 during the transition. If startup fails, Minahasa calls `onShutdown()` on the rejected replacement and tries to restore the previous hosts if they can be restarted. If restoration fails, the listener continues to return HTTP 503 until a later reload succeeds.

`minahasa generate openapi` runs `onStartup()` before constructing Minahasa and calls `onShutdown()` when generation ends. Write `onShutdown()` so it can release resources after a partial startup. Its optional `signal` argument contains the signal on signal-driven shutdown and is `undefined` during reload and OpenAPI generation.

## Standalone applications

Register the same cleanup on the server instance and call `shutdown()` to drain HTTP and run the listeners.

```ts
const app = new Minahasa(config, vHostManager);

app.on('shutdown', async () => {
  if (db.isInitialized) await db.destroy();
});

await app.listen();

// When the application needs to stop:
await app.shutdown();
```

Registering a `shutdown` listener also enables signal handling. Repeated calls to `shutdown()` share the same shutdown until the server starts again. Use `close()` for HTTP-only shutdown.

## Underlying server events

The server has `ready(port)`, `shutdown(signal?)`, and `error(error)` events. Listeners can be synchronous or asynchronous. `on()` and `once()` return an unsubscribe function. Use `off()` and `removeAllListeners()` to remove listeners. Minahasa logs shutdown listener failures and continues running the remaining listeners.

The server also reports `listening`, `listeningPort`, `listeningHost`, and `hosts`. `listen()` returns the underlying Node server. When the configured port is `0`, `listeningPort` and `ready` report that configured value, not the allocated port. In technical tests inspect `address()` on the returned Node server for the effective port.
