---
description: Manage server startup, development reloads, lifecycle events, and graceful shutdown.
---

# Server Lifecycle & Events

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

`minahasa dev` loads the exported app or virtual hosts, starts a listener, and prints a banner when the listener is ready. A virtual host collection requires exactly one default host. When a watched file changes, the CLI reloads the application on the same listener. Source-only reloads validate the candidate before draining the active app. With CLI `0.0.1` or later, env reloads drain active handlers before evaluating the candidate with refreshed values. See [Environment file reloads](./minahasa-dev.md#environment-file-reloads).

In single-process mode, on `SIGINT` or `SIGTERM`, `minahasa dev` stops the file watchers first. Both `dev` and `start` then stop accepting new connections, wait for active HTTP responses and handlers, and await shutdown listeners. Both commands use the same internal bootstrap to load configuration, await application startup, and construct Minahasa. Production loads the compiled modules without a launcher. Run `minahasa build` again if an older build lacks the separate configuration module.

The `shutdown` event moved from before HTTP close to after HTTP close and handler completion. If an existing listener must run before draining, move that work into the code that initiates shutdown. Database cleanup belongs in the shutdown listener so active requests can finish their queries and transactions.

In standalone use, constructing or importing `Minahasa` does not open a listener. The caller starts it with `listen()` and manages shutdown. This applies both to the single-application mode and to a server supplied with a manager. The CLI owns the listener for CLI applications.

## Cluster applications

In cluster mode, application startup runs in each worker. The CLI primary manages worker creation, readiness, and bounded automatic replacement without importing the application entry point. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration) for restart limits and current restrictions.

The primary coordinates cluster shutdown and development reloads. In development, the primary owns the file watchers. Primary lifecycle hooks are available through configuration. See [Cluster development reload](./minahasa-dev.md#cluster-development-reload).

## Cluster graceful shutdown

On `SIGINT` or `SIGTERM`, the primary disables automatic replacement immediately, cancels queued restarts, and sends a shutdown request to every worker. A shutdown request received during worker startup is processed when bootstrap finishes. The startup process still has a shutdown deadline.

Each worker marks its server as draining, closes its listener, waits for existing HTTP responses and handlers, then runs `defineApp().onShutdown()` and `onWorkerShutdown()`. A handler that continues work after sending its response is also awaited. The worker disconnects after cleanup completes. The primary waits for every worker to exit before running `onPrimaryShutdown()`.

Repeated primary signals and shutdown calls share one shutdown operation. The first signal is passed to app, worker, and primary cleanup. Programmatic shutdown passes no signal. Cleanup hooks run at most once and intentional shutdown exits are not replaced.

The worker phase has a fixed 30-second deadline covering drain, active handlers, and resource cleanup. Workers run this phase concurrently. A worker that exceeds the deadline, cannot receive the IPC request, or fails during shutdown is reported as a failure. A timed-out or unreachable worker is force-terminated. The primary continues cleanup of the other workers and exits with status 1. Application cleanup errors in CLI servers also set failure status.

Primary cleanup starts after workers exit and has a separate fixed 30-second deadline. If an asynchronous primary hook never settles, the primary reports the timeout and exits forcibly with status 1. These deadlines are currently internal defaults and have no configuration option. They apply to the CLI cluster coordinator. The existing single-process and standalone APIs keep their current timeout behavior.

Idle HTTP connections close with the listener. Long-lived streaming responses can finish within the worker deadline, otherwise their worker is terminated and clients observe a closed connection. WebSocket connections follow the existing server close behavior and are disconnected when drain begins. Cleanup and response completion cannot be guaranteed for a worker terminated after its deadline or after the primary is killed abruptly.

For deployment supervisors, allow time for both the worker phase and primary cleanup. Keep database and scheduler teardown idempotent and return a promise for work the CLI must await.

## Primary and worker hooks

Use `defineConfig()` to register process lifecycle hooks. The CLI can run primary hooks without importing the application entry point. Keep configuration imports free of resource initialization. Import primary-only services inside `onPrimaryStartup()` and serving-process services inside `onWorkerStartup()` or application startup.

| Hook                         | Cluster                                                     | Single process              |
| ---------------------------- | ----------------------------------------------------------- | --------------------------- |
| `onPrimaryStartup()`         | Once before forking workers                                 | Once before worker startup  |
| `onWorkerStartup()`          | In each worker before loading its app                       | Once before loading the app |
| `onWorkerShutdown(signal?)`  | After that worker's app cleanup when it shuts down normally | After app cleanup           |
| `onPrimaryShutdown(signal?)` | Once after managed workers exit                             | Last, after worker cleanup  |

In single-process mode the startup order is primary hook, worker hook, application import, then `defineApp().onStartup()`. Shutdown runs `defineApp().onShutdown()`, the worker hook, then the primary hook. The CLI awaits asynchronous hooks.

Startup failures clean up each attempted process phase in reverse order, including a phase whose startup failed partway. Process cleanup runs at most once, including when shutdown is called repeatedly. A cleanup hook failure is logged, sets exit status 1, and allows remaining process cleanup to run. Hooks for phases never started are skipped.

Development reload continues to run the existing app hooks for each app generation. Process hooks run once for the serving process and remain active across app reloads in both modes. Worker replacement runs worker and app startup again in the replacement, while the primary job stays active. Background jobs that need stable settings can capture values when their process hook starts. See [Development reloads](./environment-variables.md#development-reloads) for how env reloads affect `process.env`.

Shutdown signals are optional. Signal-driven shutdown passes the received signal. Programmatic shutdown and failed startup have no signal. Forced termination, primary loss, or a shutdown timeout can bypass worker cleanup. Normal cluster shutdown waits for worker draining and cleanup before running primary cleanup.

`minahasa generate openapi` keeps its existing app startup and shutdown behavior and does not execute configuration process hooks. Direct `new Minahasa()` callers manage their own resource lifecycle.

### Cron job in the primary

This optional example uses [node-cron](https://www.nodecron.com/api-reference.html). Install it in the consumer project with `npm install node-cron`. Minahasa does not include a scheduler dependency.

```ts [minahasa.config.ts]
import { defineConfig } from 'minahasa';

let job: import('node-cron').ScheduledTask | undefined;

export default defineConfig({
  cluster: { workers: 4 },
  async onPrimaryStartup() {
    const { default: cron } = await import('node-cron');
    job = cron.schedule('*/5 * * * *', () => {
      console.log('Running the scheduled task');
    });
  },
  async onPrimaryShutdown() {
    await job?.destroy();
    job = undefined;
  },
  onWorkerStartup() {
    console.log('Starting serving-process resources', process.pid);
  },
  onWorkerShutdown() {
    console.log('Releasing serving-process resources', process.pid);
  },
});
```

The job starts once per CLI primary, or once in single-process mode. Replacing a worker does not start another job. Multiple CLI instances or deployments each have their own primary, so globally unique jobs require application-level coordination. Track and await any asynchronous job work that must finish before primary cleanup returns.

### Database pool per worker

Existing `defineApp()` hooks remain suitable for database resources used by routes. Keep their initialization in one hook and keep the database import in the application graph. For example, the advanced example already initializes TypeORM in app startup and closes it in app shutdown. These callbacks run in each worker and in the single serving process.

For a MySQL TypeORM pool, set the consumer data source's [poolSize](https://typeorm.io/docs/drivers/mysql/) to the desired per-process limit, for example `poolSize: 5`. Four workers then permit up to 20 pool connections. Allow additional capacity for primary jobs and other application instances. Run schema migrations or synchronization through a separately coordinated deployment step when several workers start together.

```ts [src/minahasa.ts]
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

In-memory caches and sessions are private to each worker. Use shared storage when requests served by different workers must see the same state. Do not import the application or create its pool at configuration module scope, as the primary also loads configuration.

A useful connection budget is `worker count × poolSize × deployment instances`, plus connections used by primary jobs, migrations, and other clients. The pool limit is per process; it is not a shared pool in the primary. Worker replacement or reload resets that process's in-memory cache and sessions. Connection affinity alone does not preserve state across replacement, so use shared storage for sessions and coordinate cache invalidation across workers when consistency is required.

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

The entry can instead use `defineApp({ app })` with a single `Application`; see [the development entry point](./minahasa-dev.md#set-up-the-entry-point). Supply exactly one of `app` or `vhosts`.

During dev reload, Minahasa validates the candidate before pausing traffic. It waits for previous handlers to finish and runs cleanup before activating the replacement. New requests and upgrades receive HTTP 503 during the transition. If activation fails, Minahasa cleans up the rejected replacement and tries to restart the previous application. If restoration fails, the listener continues to return HTTP 503 until a later reload succeeds. In cluster mode the primary coordinates the workers without importing the application entry.

Both `minahasa generate openapi` and `minahasa generate asyncapi` run application startup and shutdown hooks without opening a listener or running process hooks. Write `onShutdown()` so it can safely run after partial startup or for a rejected reload candidate whose startup has not run. Its optional `signal` argument contains the signal on signal-driven shutdown and is `undefined` during reload and generation.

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

The server also reports `listening`, `listeningPort`, `listeningHost`, and `hosts`. `listen()` returns the underlying Node server. When the configured port is `0`, `listeningPort` and `ready` report the actual allocated port.
