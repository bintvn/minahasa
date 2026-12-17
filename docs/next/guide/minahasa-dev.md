---
description: Set up the Minahasa development server, configure the listener, and reload virtual hosts when source files change.
---

# minahasa dev

Start a development server and reload its virtual hosts when source files change. Startup errors exit with status 1.

## Set up the entry point

Run the command from the application root. Create `src/minahasa.ts` for a TypeScript project or `app/minahasa.js` for a JavaScript project. If both files exist, the CLI uses `src/minahasa.ts`, matching the build command.

Export your `VirtualHost` instances as a default object or as named exports. The CLI starts the HTTP listener using the same internal bootstrap as `minahasa start`. Only development starts a file watcher.

Use [`defineApp()`](./server-lifecycle.md#cli-applications) to export virtual hosts together with a cleanup callback.

Follow the [minimal setup](./getting-started.md#minimal-setup) to register routes on a `Router`, mount it on a `VirtualHost`, and export the host collection. The CLI also accepts named exports and CommonJS exports. Exactly one host must be the default host.

## JavaScript entry points

The CommonJS example exports an object from `app/minahasa.js`:

```js [app/minahasa.js]
const localhost = require('./localhost');
const devTunnelHost = require('./chnwsrwm-3000.asse.devtunnels.ms');
module.exports = { localhost, devTunnelHost };
```

The ESM example imports the same host modules and uses `export default { localhost, devTunnelHost }`. Each host mounts its own router. See [Repository Examples](./examples.md).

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

In single-process mode, save a source file under the entry point's directory to reload the virtual hosts on the same listener. Cluster development currently requires restarting the CLI to apply source changes.

## Options

`--workers <count>` requests cluster mode with a positive integer or `auto`, overriding the project worker count. Even `--workers 1` starts a primary and one worker. Cluster mode currently requires a manual CLI restart after source changes. Automatic reload remains available in single-process mode. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration).

- `-h, --host <string>` overrides the configured listening host. Default is `localhost`.
- `-p, --port <number>` overrides the configured listening port. The range is 0 through 65535. Default is `3000`.
- `--help` shows command help.

```sh
npm run dev -- --host 127.0.0.1 --port 3001
npm run dev -- --help
```

Use [minahasa build](./minahasa-build.md) to compile TypeScript with the project's `tsconfig.json`.

## Reloading and troubleshooting

The CLI sets `NODE_ENV=development`, `MINAHASA_DEV=true`, `MINAHASA_LISTEN_PORT`, and `MINAHASA_LISTEN_HOST`. The development listener reads `trustProxy` from the server configuration. The default is `false`. Use `minahasa build` and `minahasa start` for production.

The watcher monitors the entry point directory recursively. It debounces changes for 150 ms and accepts `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`, and `.json`. It ignores declaration files, backup files ending in `~`, and the `node_modules`, `.git`, `dist`, `build`, `.turbo`, and `coverage` directories. A successful reload replaces the host collection on the same listener; it does not restart the process. A failed reload is reported and leaves the existing collection active. Shutdown closes the watcher.

If startup reports a missing entry point, create `src/minahasa.ts` or `app/minahasa.js` in the application root. If the export is empty or invalid, export configured `VirtualHost` instances. If the port is in use, stop the conflicting process or choose another port. For a failed reload, correct the reported source error and save again.
