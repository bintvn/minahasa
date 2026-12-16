---
description: Manage server startup, development reloads, lifecycle events, and graceful shutdown.
---

# Server Lifecycle & Events

`minahasa dev` loads the exported virtual hosts, starts a listener, and prints a banner when the listener is ready. It requires exactly one default host. A load or startup failure is reported to the terminal. When a watched file changes, the CLI reloads the hosts on the same listener; a failed reload leaves the previous collection active.

On `SIGINT` or `SIGTERM`, `minahasa dev` closes the watcher and shuts down the HTTP server. `minahasa start` stops accepting new connections and waits for active responses to finish. Run `minahasa build` again to regenerate a launcher built with an older version of Minahasa.

The CLI does not provide its server instance to the entry point. See [minahasa dev](./minahasa-dev.md) for watch behavior and [Proxies, Health & Limits](./production-and-operations.md) for the underlying server operations.

## Underlying server events

The server has `ready(port)`, `shutdown(signal?)`, and `error(error)` events. These are separate from a virtual host's `onError()` request handler. The CLI attaches a `ready` listener for its banner and a `shutdown` listener to enable signal handling. Server event listeners can be synchronous or asynchronous. `on()` and `once()` return an unsubscribe function; `off()` and `removeAllListeners()` remove listeners. Shutdown listeners run before signal-driven close, and failures in those listeners are logged without stopping the remaining shutdown listeners. Calling `close()` directly does not emit the shutdown event.

The server also reports `listening`, `listeningPort`, `listeningHost`, and `hosts`. `listen()` returns the underlying Node server. When the configured port is `0`, `listeningPort` and `ready` report that configured value, not the allocated port. In technical tests inspect `address()` on the returned Node server for the effective port.
