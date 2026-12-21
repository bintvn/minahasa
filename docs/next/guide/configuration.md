---
description: Configure Minahasa listeners, HTTP limits, trusted proxies, hostnames, and virtual host options.
---

# Server & Host Options

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

Set server options in `minahasa.config.ts` or `minahasa.config.js`. The `dev` and `start` commands accept flags that override the listening host and port. Configure a single application with the default `minahasa(options)` factory, or install `@minahasa.js/virtual-host` and configure each host with `new VirtualHost(options)`.

## Define configuration

Use `defineConfig()` for typed options and callback parameters in TypeScript or a JavaScript editor with type checking.

```ts
import { defineConfig } from 'minahasa';

export default defineConfig({
  port: 3000,
  trustProxy: true,
});
```

The helper returns the same object without adding defaults or performing runtime validation. Existing plain object exports remain supported. See [Migration from v0.0.13 to v0.0.14](./migration-from-v0-0-13-to-v0-0-14.md) for the current upgrade, or the [v0.0.12 migration guide](/v0.0.12/guide/migration-from-v0-0-11-to-v0-0-12.md) for `defineConfig()` examples.

## Standalone server modes

The named `Minahasa` class supports four constructor forms:

```ts
new Minahasa();
new Minahasa(config);
new Minahasa(manager);
new Minahasa(config, manager);
```

Without a manager, the server uses one application and accepts routes, routers, handlers, static files, and realtime registrations directly. With a manager, register these on the target application or virtual host instead. Configure `openapi` and `asyncapi` on each application or host in manager mode; they are rejected in the server configuration for that mode.

Constructing the server does not open a listener. A standalone caller owns the listener and calls `listen()`; the CLI manages its own listener. See [Server Lifecycle & Events](./server-lifecycle.md).

## Server options

| Option             | Default           | Behavior                                                                                                                   |
| ------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `host`             | `'localhost'`     | Listener bind address.                                                                                                     |
| `port`             | `3000`            | CLI listener port, from 1 through 65535. Direct `new Minahasa()` callers can also use `0` for OS allocation.               |
| `xPoweredBy`       | `'Minahasa.js'`   | Default `X-Powered-By` value. Use `false` to suppress it.                                                                  |
| `trustProxy`       | `false`           | Controls which peers can supply forwarding headers. See [Trusted Proxies](./production-and-operations.md#trusted-proxies). |
| `maxBodyBytes`     | `1048576` (1 MiB) | Byte limit for body helpers and JSON body validation. An individual route can override it.                                 |
| `http`             | `{}`              | Node.js listener timeout options in milliseconds.                                                                          |
| `onRequestEnd`     | Unset             | Receives metadata for finished and aborted requests.                                                                       |
| `readinessCheck`   | Unset             | Optional dependency check for `app.readinessHandler`.                                                                      |
| `readinessTimeout` | Unset             | Milliseconds to wait before aborting the dependency check. An unset value lets the check finish without a deadline.        |

Under `http`, set `headersTimeout`, `requestTimeout`, or `keepAliveTimeout` to override Node.js defaults. Minahasa sets the default `connectionsCheckingInterval` to at most 30,000 ms and shortens it to match any smaller configured header or request timeout. Set `connectionsCheckingInterval` explicitly to override this interval.

Both development and production CLI applications can load callbacks from the configuration. The production build emits a separate configuration module and preserves functions such as `onRequestEnd`, `readinessCheck`, and a `trustProxy` predicate. See [minahasa build](./minahasa-build.md) for import and deployment requirements.

## CLI process lifecycle configuration

`defineConfig()` accepts `onPrimaryStartup()`, `onPrimaryShutdown(signal?)`, `onWorkerStartup()`, and `onWorkerShutdown(signal?)`. All hooks can be asynchronous. They also run in single-process mode with primary startup first and primary cleanup last. The CLI validates that each provided hook is a function. See [Primary and worker hooks](./server-lifecycle.md#primary-and-worker-hooks) for exact ordering and cron/database examples.

## CLI cluster configuration

Cluster configuration is optional. Omit `cluster` or use `cluster: false` to run a single process. Both `minahasa dev` and `minahasa start` accept `--workers <count>`, which overrides the worker count from project configuration and requests cluster mode even when configuration says `cluster: false`.

To return to single-process mode, stop the CLI, remove `--workers`, and omit `cluster` or set it to `false`. `--workers 0` is invalid.

```ts
import { defineConfig } from 'minahasa';

export default defineConfig({
  cluster: { workers: 'auto' },
});
```

The accepted count is a positive safe integer or the exact string `'auto'`. `auto` resolves at startup using [Node.js `os.availableParallelism()`](https://nodejs.org/api/os.html#osavailableparallelism). A result of one still requests cluster mode. Numeric strings are accepted by the CLI as counts, while the configuration object requires a number or `'auto'`.

| Configuration           | CLI override     | Selected mode                   |
| ----------------------- | ---------------- | ------------------------------- |
| Omitted or `false`      | None             | Single process                  |
| `{ workers: 1 }`        | None             | Cluster with one worker         |
| `{ workers: 4 }`        | `--workers 2`    | Cluster with two workers        |
| `false`                 | `--workers 1`    | Cluster with one worker         |
| `{ workers: 'auto' }`   | None             | Cluster with the resolved count |
| Any valid configuration | `--workers auto` | Cluster with the resolved count |

Invalid configuration is rejected even when a CLI worker override is present. Zero, negative numbers, fractions, missing counts, and unknown strings are rejected before the CLI checks the listener port or loads the application entry point.

The CLI primary checks the listener port once, then starts the requested workers on the same host and port through Node.js cluster. Each worker loads its own application and configuration, awaits application startup, and starts a Minahasa instance. The primary does not import the application entry point or run its startup callbacks. It reports cluster readiness after every requested worker finishes startup. The core `new Minahasa()` constructor does not manage cluster processes.

Unexpected worker exits, including exit code 0, trigger a replacement after 250 ms. Each worker slot allows five replacements within a rolling 60-second window. A worker must finish startup within 30 seconds. Repeated failure exhausts the restart budget, stops the remaining workers, and exits with status 1. These limits are currently fixed. Workers intentionally stopped through Node.js cluster disconnect/kill are not replaced. Intentionally removing a worker before initial cluster readiness fails startup. A worker removed after readiness reduces the running count until the CLI is restarted.

Each worker has its own application state and database pool. Existing `onStartup` and `onShutdown` hooks belong to each worker. Review cron jobs and connection limits before enabling cluster. Use `onPrimaryStartup` and `onPrimaryShutdown` in configuration for primary-owned jobs, and `onWorkerStartup` and `onWorkerShutdown` for serving-process resources. See [Primary and worker hooks](./server-lifecycle.md#primary-and-worker-hooks) for ordering, failures, and examples.

The cluster primary watches for development changes and reloads all workers from the same source snapshot. Starting with CLI `0.0.1`, it also shares one set of resolved file values on each env reload. Process hooks and primary jobs remain active. Restart the CLI to apply changes to configuration values read at startup, including the listener and worker count. See [Cluster development reload](./minahasa-dev.md#cluster-development-reload).

Cluster shutdown disables replacements, cancels pending restart attempts, and asks workers to close their listeners, finish active responses and handlers, and run app and worker cleanup. Workers have a fixed 30-second deadline. An unresponsive worker is terminated and exit status becomes 1. Primary cleanup runs after all workers exit and has its own fixed 30-second deadline. See [Cluster graceful shutdown](./server-lifecycle.md#cluster-graceful-shutdown) for signals, long-lived connections, and failure behavior.

## Virtual host options

| Option       | Default   | Behavior                                                                                                         |
| ------------ | --------- | ---------------------------------------------------------------------------------------------------------------- |
| `host`       | Unset     | One hostname or an array of aliases. Supports exact names, `*.example.test`, and `*`.                            |
| `default`    | `false`   | Enables fallback selection when no hostname pattern matches.                                                     |
| `autoStart`  | `true`    | Starts the virtual host in an active state. Call `host.start()` to activate one created with `autoStart: false`. |
| `openapi`    | Disabled  | `true` serves the host's document at `GET /openapi.json`. An object supplies host-specific options.              |
| `xPoweredBy` | Inherited | Defaults to the framework value and overrides the server header. Set `false` to remove it.                       |

Minahasa selects an exact match first, then a wildcard suffix, then a `*` catch-all, then the default host. A default host automatically gets `localhost` and `127.0.0.1` aliases as well as its explicit hostnames. The listener bind address is not automatically an alias. See [Virtual Hosts & Routing](./virtual-hosts-and-routing.md) for host registration and router prefixes.

## Listener lifecycle

The CLI owns its listener. To manage draining and bounded close operations in your application, use the [server lifecycle API](./server-lifecycle.md).
