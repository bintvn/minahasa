---
description: Set up the Minahasa development server, configure the listener, and reload virtual hosts when source files change.
---

# minahasa dev

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

Start a development server and reload the application or its virtual hosts when source files change. Startup errors exit with status 1.

## Set up the entry point

Run the command from the application root. Create `src/minahasa.ts` for a TypeScript project or `app/minahasa.js` for a JavaScript project. If both files exist, the CLI uses `src/minahasa.ts`, matching the build command.

Export a definition containing either one `Application` as `app` or a non-empty `vhosts` map of virtual hosts. The CLI starts the HTTP listener; only development starts a file watcher. Existing direct host maps and named host exports are also supported.

Use [`defineApp()`](./server-lifecycle.md#cli-applications) to export the application or hosts together with lifecycle callbacks. Do not supply both `app` and `vhosts`.

Follow the [minimal setup](./getting-started.md#minimal-setup) to create a single application with routes registered directly on `app`. The CLI also accepts named exports and CommonJS exports. When using a virtual host collection, exactly one host must be the default host.

For a single application without virtual hosts:

```ts [src/minahasa.ts]
import { Application, defineApp } from 'minahasa';

const app = new Application();
app.get('/', (_request, response) => response.json({ message: 'Hello world!' }));

export default defineApp({ app });
```

For multiple hosts, install `@minahasa.js/virtual-host` and use its `VirtualHost` in the `vhosts` map. The CLI manages the listener in both forms.

## JavaScript entry points

The generated JavaScript templates already export a single application. To use a virtual host instead, install `@minahasa.js/virtual-host` and replace `app/minahasa.js` with one of these examples. Both serve `GET /` and export a default virtual host through `defineApp()`.

::: code-group

```js [CommonJS: app/minahasa.js]
const { defineApp } = require('minahasa');
const { VirtualHost } = require('@minahasa.js/virtual-host');

const localhost = new VirtualHost({ default: true });
localhost.get('/', (_request, response) => response.json({ message: 'Hello world!' }));

module.exports = defineApp({ vhosts: { localhost } });
```

```js [ESM: app/minahasa.js]
import { defineApp } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';

const localhost = new VirtualHost({ default: true });
localhost.get('/', (_request, response) => response.json({ message: 'Hello world!' }));

export default defineApp({ vhosts: { localhost } });
```

:::

Use `"type": "commonjs"` (or omit `type`) in `package.json` for the CommonJS entry. Use `"type": "module"` for ESM. When splitting ESM hosts into files, include `.js` in relative imports, for example `import localhost from './localhost.js'`. See [Repository Examples](./examples.md) for applications with multiple hosts.

## Run the server

Add `minahasa.config.ts` for a TypeScript entry point or `minahasa.config.js` for a JavaScript entry point at the application root. Export a configuration object as the default export for ESM or via `module.exports` for CommonJS. If no configuration file exists, the CLI uses framework defaults. When both configuration files exist, it prefers `minahasa.config.ts`.

To configure the server from `.env` files, see [Environment Variables](./environment-variables.md).

Add the `dev` script to `package.json`. The TypeScript example uses ES modules.

```json
{
  "type": "module",
  "scripts": {
    "dev": "minahasa dev"
  }
}
```

```sh
npm run dev
```

The server listens on `localhost:3000` by default. In another terminal, request the example route.

```sh
curl http://localhost:3000/
```

Save a source file under the entry point's directory to reload the application or virtual hosts on the same listener. In cluster mode, one watcher in the primary coordinates every worker.

## Options

`--workers <count>` requests cluster mode with a positive integer or `auto`, overriding the project worker count. Even `--workers 1` starts a primary and one worker. The primary watches source files and coordinates reload across workers while retaining their process IDs. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration).

- `-h, --host <string>` overrides the configured listening host. Default is `localhost`.
- `-p, --port <number>` overrides the configured listening port. The range is 1 through 65535. Default is `3000`.
- `--help` shows command help.

```sh
npm run dev -- --host 127.0.0.1 --port 3001
npm run dev -- --help
```

Use [minahasa build](./minahasa-build.md) to compile TypeScript with the project's `tsconfig.json`.

## Reloading and troubleshooting

The CLI sets `NODE_ENV=development`, `MINAHASA_DEV=true`, `MINAHASA_LISTEN_PORT`, and `MINAHASA_LISTEN_HOST`. The development listener reads `trustProxy` from the server configuration. The default is `false`. Use `minahasa build` and `minahasa start` for production.

The watcher monitors the entry point directory recursively. It debounces changes for 150 ms and accepts `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`, and `.json`. It ignores declaration files, backup files ending in `~`, and the `node_modules`, `.git`, `dist`, `build`, `.turbo`, and `coverage` directories. A successful reload replaces the host collection on the same listener; it does not restart the process. A load or validation failure leaves the current collection active. A failed startup attempts to restore the previous collection. If restoration fails, requests receive HTTP 503 until a corrected reload succeeds. Shutdown closes the watcher.

If startup reports a missing entry point, create `src/minahasa.ts` or `app/minahasa.js` in the application root. If the export is empty or invalid, export an application definition or configured virtual hosts. If the port is in use, stop the conflicting process or choose another port. For a failed reload, correct the reported source error and save again.

## Cluster development reload

The primary captures one stable in-memory source snapshot for each generation and sends it to the workers. TypeScript is compiled once in the primary using the project's compiler settings when a compiler is installed. No application module is evaluated in the primary. Workers load the snapshot at the original file URLs, preserving relative paths and `import.meta.url`.

Snapshots preserve imported and local `require` bindings. For hybrid ES modules that use a free `require` reference, the loader supplies a CommonJS require function without replacing lexical bindings.

Workers first load and validate a candidate without stopping the current hosts. Once every worker prepares successfully, they reject new requests with HTTP 503, finish active handlers, and close the previous app resources. All workers start the candidate before the primary resumes service. Worker processes stay alive, and process lifecycle hooks and primary jobs remain active across app reloads.

If candidate startup fails, workers clean up the rejected candidate and attempt to restart the previous generation. Recovery is coordinated before serving resumes. A recovery failure keeps workers paused until a later corrected reload succeeds. Load or compilation errors discovered before the pause leave the old generation serving.

Rapid changes are debounced and reloads are serialized. Changes made while a reload is active are handled by a later reload. During worker replacement, source changes wait for workers to become ready. A replacement uses the last committed snapshot, so a crash does not load an uncommitted edit. Shutdown stops the watcher, aborts pending coordination, and drains worker resources through the normal shutdown path.

Each worker reload phase has a fixed 30-second deadline. A worker that cannot complete a phase is terminated and replaced using the committed generation within the normal restart budget. HTTP 503 during app replacement is expected. Existing WebSocket connections close when replacement begins.

The snapshot covers code and JSON modules within the entry directory. It excludes dependency and output directories, declarations, and symbolic links. Imports outside that directory, filesystem reads, native addons, and package resolution still use the filesystem and are outside the snapshot. Restart the CLI for changes to configuration, environment files, package settings, process hooks, dependencies, or modules outside the watch directory. Production start does not create a watcher.

## Startup banner and worker logs

The CLI prints one startup banner after the server is ready. In cluster mode the primary waits for every requested worker to finish bootstrap, including application startup and listener creation. Workers do not print banners or clear the terminal. Restarting or reloading a worker produces event logs and does not repeat the banner.

Both `minahasa dev` and `minahasa start` display console output from the initial application `onStartup` hook after the banner. Each worker retains its log prefix. If the hook throws, its buffered output is printed with the startup diagnostics.

The summary shows Development or Production mode, the process mode and PID, listening host and port, environment files, and the resolved worker count for a cluster. Development also shows the watch directory. The cluster virtual host table is a startup snapshot from the first worker. Its host IDs belong to that worker.

If a worker exits unexpectedly, logs show Recovering and the ready worker count. Successful replacement reports restored capacity. An intentional worker stop reports Reduced capacity. A startup failure produces diagnostics without a ready banner.

Process labels identify where output originated.

- `[process PID 1200]` identifies the CLI startup process.
- `[primary PID 1200]` identifies a cluster supervisor event.
- `[primary PID 1200] [worker ID 2 PID 1300]` identifies a supervisor event concerning that worker.
- `[worker ID 2 PID 1300]` identifies worker stdout or stderr, including application logs and stack traces.

Interactive terminals retain the colored banner. CI, dumb terminals, and noninteractive output use a plain banner without screen-clearing sequences. Application-provided colors are preserved. Worker output stays on its original stdout or stderr channel, with line prefixes and UTF-8 preserved.
