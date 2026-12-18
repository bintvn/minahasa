---
description: Upgrade Minahasa from v0.0.11 to v0.0.12, including CLI, cluster, and realtime changes.
---

# Migration from v0.0.11 to v0.0.12

This guide covers the changes planned for v0.0.12, currently available in the unreleased Next documentation.

## Upgrade checklist

| Step                                                                                                            | Required or optional                                                     | Verification                                                                                         |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Rebuild production output and deploy the complete `.minahasa/` directory with matching CLI/runtime dependencies | Required for the new CLI bootstrap                                       | Run `minahasa build`, then `minahasa start`, and request an existing route on the same port          |
| Replace direct `node .minahasa/minahasa.server.js` deployment commands with `minahasa start`                    | Required if your deployment used the old launcher                        | Check the deployment command and confirm startup without a launcher file                             |
| Wrap the existing configuration in `defineConfig()`                                                             | Optional; plain objects remain supported                                 | Preserve option values and callbacks, then check `dev` and `build/start` before enabling cluster     |
| Enable `cluster` or `--workers`                                                                                 | Optional; omission keeps single-process mode                             | Audit singleton jobs, pool limits, sessions, and schema setup first; verify serving PIDs and cleanup |
| Adapt application log parsers                                                                                   | Required if they parse worker output as unprefixed lines or raw JSON     | Check worker ID/PID prefixes on stdout and stderr                                                    |
| Review realtime routes, access checks, and specification generation                                             | Required when adopting realtime mounts or relying on generated filenames | Check middleware order, path conflicts, and generated OpenAPI output                                 |

The walkthrough below separates these changes. Keep cluster disabled while verifying the configuration migration. To return from cluster to a single process, remove `--workers` and omit `cluster` or set it to `false`, then restart the CLI.

## Realtime and generated specifications

WebSocket and Socket.IO mounts are new in v0.0.12. Existing HTTP-only applications do not need to install an adapter or enable AsyncAPI. To add them, install the separate [ws](./plugins/ws.md) or [Socket.IO](./plugins/socket.io.md) plugin and register it with `host.realtime()` or `router.realtime()`.

When adding a realtime mount to an existing path, move any access checks that must also protect WebSocket upgrades from an ordinary GET handler into middleware registered before the mount. Ordinary HTTP handlers are skipped for upgrades claimed by a realtime mount. Socket.IO polling also uses HTTP GET and POST: use a static transport path without overlapping HTTP routes, and place local mounts before catch-all proxies. If a proxy catches specification requests, exclude `/openapi.json` and `/asyncapi.json` or your configured endpoints from its filter.

Existing OpenAPI generation still uses `minahasa generate openapi`. Realtime mounts can add transport operations and, when AsyncAPI is enabled, `x-asyncapi` links. Run `minahasa generate asyncapi` separately to create the companion files. Filenames are now allocated across running hosts with either specification enabled, so a colliding host that only enables AsyncAPI can change an OpenAPI file's numeric suffix. Check scripts that depend on generated filenames. A failed `generate` command now exits with status 1.

If multiple application instances share a virtual host manager, give each listener its own manager and realtime mounts before adding realtime endpoints. HTTP-only applications can continue to share a manager. For polling across workers, route each session to its owning worker. See the [realtime guide](./realtime.md) for lifecycle and deployment details.

`Schema.toJSONSchema(schema, direction)` remains compatible and still defaults to `draft-2020-12`. An optional third argument selects a different supported target.

## Adopt `defineConfig()` optionally

Applications exporting a plain configuration object can keep their existing configuration. You can adopt `defineConfig()` to get typed options and callback parameters. Keep your current option values when migrating.

### TypeScript

Before, in `minahasa.config.ts`.

```ts
import type { MinahasaConfig } from 'minahasa';

const config: MinahasaConfig = { port: 3000, trustProxy: true };
export default config;
```

After.

```ts
import { defineConfig } from 'minahasa';

export default defineConfig({ port: 3000, trustProxy: true });
```

### JavaScript ESM

Before, in `minahasa.config.js` for a project with `"type": "module"`.

```js
/** @type {import('minahasa').MinahasaConfig} */
const config = { port: 3000, trustProxy: true };
export default config;
```

After.

```js
import { defineConfig } from 'minahasa';

export default defineConfig({ port: 3000, trustProxy: true });
```

### CommonJS

Before, in `minahasa.config.js` for a CommonJS project.

```js
/** @type {import('minahasa').MinahasaConfig} */
const config = { port: 3000, trustProxy: true };
module.exports = config;
```

After.

```js
const { defineConfig } = require('minahasa');

module.exports = defineConfig({ port: 3000, trustProxy: true });
```

## Preserve callbacks and verify the result

Wrap the whole existing object, including any callbacks. `defineConfig()` returns the original object and keeps callback references intact. The helper does not validate values at runtime.

Production builds now preserve callbacks in a separate configuration module. See [Server & Host Options](./configuration.md) for supported options.

After upgrading Minahasa, run your type checks and `minahasa dev`. Verify an existing route on the same port, then stop development and run `minahasa build` followed by `minahasa start`. Confirm the same route responds. For configurations with callbacks, verify them in both development and production.

No cluster configuration is required for this migration. The commands continue to run in a single process.

## Rebuild production artifacts

Rebuilding is required to adopt the separate configuration module. Run `minahasa build` and deploy the entire `.minahasa/` directory with your runtime dependencies.

Previously, configuration values were embedded in `.minahasa/minahasa.server.js`. The build now emits `.minahasa/minahasa.config.js` alongside the application. The CLI now constructs Minahasa directly through a shared bootstrap for `dev` and `start`. The build no longer generates `minahasa.server.js`.

If deployment scripts copy individual files, add `minahasa.config.js` to the files they deploy. Rename an application source file that would emit the reserved root filename `minahasa.config.js`.

Environment reads in configuration now run at server startup. For example, `port: Number(process.env['APP_PORT'] ?? '3000')` reads the production value when you start the server. Supply production environment values at runtime, and verify the listening port after deployment. Configuration is no longer executed during the build. Invalid configuration exports are rejected at startup.

Static local configuration imports are bundled, while package imports remain runtime dependencies. Check filesystem paths and computed imports that depend on the source file location, as these must work from the compiled configuration's location. See [minahasa build](./minahasa-build.md) for deployment requirements.

If deployment scripts previously ran `node .minahasa/minahasa.server.js`, change them to `minahasa start` (or an npm script that runs it). Deploy matching CLI and build versions. Builds from v0.0.11 without a separate configuration module must be rebuilt. The CLI reports a rebuild instruction instead of running their old launcher.

Development now prefers `src/minahasa.ts` when both TypeScript and JavaScript entry points exist, matching the build command. Move or remove an unintended TypeScript entry if the JavaScript app should run. Both commands prefer `minahasa.config.ts` over `minahasa.config.js`. Development also accepts an absent configuration file and uses framework defaults.

## Optional worker selection

Existing applications remain in single-process mode when `cluster` and `--workers` are omitted. To keep that mode explicitly, use `defineConfig({ cluster: false })`.

v0.0.12 accepts `cluster: { workers: 1 }`, `cluster: { workers: 4 }`, or `cluster: { workers: 'auto' }`. Both `dev` and `start` accept `--workers 1`, `--workers 4`, and `--workers auto`. CLI values override valid project settings. A count of one requests cluster mode, including when automatic detection returns one.

These options now start a primary and the selected number of workers on the same host and port. Unexpected worker exits are replaced within a fixed restart budget. Application startup runs per worker, so check database connection limits, scheduled jobs, and in-memory state before enabling cluster. Development cluster reload now runs through one watcher in the primary. Cluster shutdown now drains workers and awaits their cleanup before primary cleanup, with fixed deadlines. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration) for validation and precedence.

## Move singleton jobs to configuration hooks optionally

Existing `defineApp({ vhosts, onStartup, onShutdown })` exports remain supported. Keep database setup used by routes in these app hooks. Before enabling cluster, move jobs that should run once per CLI instance from app startup into `defineConfig().onPrimaryStartup`, with cleanup in `onPrimaryShutdown`. Import the job service inside the primary startup hook so workers do not initialize it while loading configuration.

Before, a scheduled job started from `defineApp().onStartup()` runs in every worker. After moving it to `onPrimaryStartup()`, it runs once per primary, and worker replacement does not start another job. Both approaches run once when cluster is disabled.

For process-wide serving resources, `onWorkerStartup()` runs before app import and `onWorkerShutdown()` runs after app cleanup. Process hooks stay active across app reloads in both single-process and cluster modes. Avoid initializing a resource in both a process hook and an app hook. See [Primary and worker hooks](./server-lifecycle.md#primary-and-worker-hooks) for complete examples and cleanup behavior.

Verify hook counts using process IDs in single-process and cluster modes. Stop and replace a worker, then confirm the primary job still has one owner. Normal primary shutdown now waits for worker cleanup. Force termination after a deadline or abrupt primary loss can still bypass cleanup.

## Allow time for coordinated cluster shutdown

Primary shutdown now sends worker shutdown requests and waits for active responses, active handlers, and app/worker hooks. Primary cleanup runs after workers exit. A worker crash during shutdown does not trigger replacement.

Configure your deployment supervisor's termination grace period to cover the fixed 30-second worker phase followed by the fixed 30-second primary cleanup phase. Timeouts and worker cleanup failures produce exit status 1. A client with a long-lived response can observe a closed connection when the worker deadline expires. The previous immediate cluster stop behavior has been replaced. Single-process timeout behavior remains unchanged. Application cleanup failures in CLI servers now also set exit status 1.

After upgrading, start a request, send `SIGTERM` to the primary, and confirm the request completes and each cleanup hook runs once. Verify the listener port can be reused after exit. See [Cluster graceful shutdown](./server-lifecycle.md#cluster-graceful-shutdown) for deadline details and limits.

## Development reload across workers

Development clusters now watch the source directory automatically. Save a source file to update every worker on the same listener. During replacement, workers finish active handlers and release app resources before starting the new generation. New requests receive HTTP 503 during the transition.

Keep route-specific pools in the app lifecycle hooks so reload can release and recreate them. Keep process-wide services and singleton jobs in process hooks, which do not restart on app reload. Write startup and cleanup hooks to support a restart of the previous app after a rejected replacement.

The primary sends the same code snapshot to all workers and does not import app modules. Changes outside the entry directory and changes to configuration, environment, or dependencies require restarting the CLI. Verify a successful update, a deliberately rejected startup followed by recovery, and a corrected source update on multiple workers. See [Cluster development reload](./minahasa-dev.md#cluster-development-reload) for snapshot scope and phase deadlines.

## Update startup checks and log parsing

The CLI now prints its banner once after startup succeeds. In cluster mode it waits for all requested workers. Workers no longer print separate banners, and the terminal is cleared only by the owning CLI process in interactive mode.

Use the banner's host, port, process mode, PID, and worker count to verify startup. A failed startup has diagnostics and exit status 1 without a ready banner. Worker replacement and development reload use event logs without repeating the startup banner.

Worker application output and stack traces now have worker ID and PID prefixes on stdout and stderr. Adjust parsers or collectors that expect unprefixed application lines or raw JSON. See [Startup banner and worker logs](./minahasa-dev.md#startup-banner-and-worker-logs) for label examples.

## Migration verification coverage

The migration sequence above was exercised using a local v0.0.11 package archive, then Next with the original plain configuration, then Next with `defineConfig()` and identical options. TypeScript, ESM, and CommonJS fixtures retained their configured port, HTTP response, trusted forwarded address, and single-process behavior through `dev` and `build/start`. See [Cluster Integration & Performance](./cluster-performance.md) for the baseline artifact, coverage, and platform limits. Verify your own callbacks, dependencies, and deployment environment before enabling cluster.

On Windows, use Node.js v24.20.0 or newer to include the upstream libuv exit-assertion fix. An isolated reproducer failed on v24.15.0 and passed on v24.24.0 during verification. See the [runtime verification notes](./cluster-performance.md#integration-coverage). This is a Node.js runtime update, independent of adopting `defineConfig()` or enabling cluster.
