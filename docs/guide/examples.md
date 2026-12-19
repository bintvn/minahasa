---
description: Run the repository examples, from minimal TypeScript and JavaScript servers to the advanced modular application.
---

# Repository Examples

## Run from a checkout

Each example has its own package and uses local `file:` dependencies. From the repository root, build the framework and install an example before running it:

```sh
npm ci
npm run build
npm ci --prefix example/minimal
npm --prefix example/minimal run dev -- --port 3001
```

Use the same install and dev commands with another example directory. Pass the port shown below to match the requests in this guide. Each example configures port `3000` by default. Run `npm run build` followed by `npm start` from an example directory to test its production build.

The JavaScript, advanced, standalone, and realtime examples use the sibling `virtual-host` checkout. Build it before installing those examples. From the Minahasa repository root, run `npm ci --prefix ../virtual-host` and `npm run build --prefix ../virtual-host`. Use the matching 0.0.13 core checkout.

| Directory                  | Format              | Dev port | Entry point       |
| -------------------------- | ------------------- | -------: | ----------------- |
| `example/minimal`          | TypeScript ESM      |     3001 | `src/minahasa.ts` |
| `example/advanced`         | TypeScript ESM      |     3000 | `src/minahasa.ts` |
| `example/minimal-commonjs` | JavaScript CommonJS |     3002 | `app/minahasa.js` |
| `example/minimal-esmjs`    | JavaScript ESM      |     3003 | `app/minahasa.js` |

All examples provide `dev`, `build`, `start`, and `generate:openapi` scripts. TypeScript examples also provide `typecheck`. The minimal TypeScript example serves `GET /` and `GET /openapi.json`:

Their configuration files use `defineConfig()` and keep cluster disabled by default. To try multiple workers, stop the current server and run `npm run dev -- --workers 2`, or build and run `npm start -- --workers 2`. CLI overrides do not require editing the example configuration. Review [primary jobs and worker resources](./server-lifecycle.md#primary-and-worker-hooks) first.

```sh
curl http://localhost:3001/
curl http://localhost:3001/openapi.json
```

Both JavaScript examples export `localhost` and `devTunnelHost`: CommonJS uses `module.exports`, and ESM uses a default export. Each host mounts its own router with `GET /`. To test tunnel routing locally, send its configured hostname in the `Host` header:

```sh
curl -H "Host: chnwsrwm-3000.asse.devtunnels.ms" http://localhost:3002/
```

Use port `3003` for the equivalent ESM request.

## Installation from package archives

To check a candidate before it appears in the registry, start in an empty application and use the compatible tarballs from the same release set. Replace these paths with the paths to your archives.

```sh
npm install --strict-peer-deps --save-exact "/absolute/path/to/minahasa-0.0.13.tgz" "/absolute/path/to/minahasa.js-virtual-host-0.0.0.tgz"
```

For a single application, install just the core archive. Include the corresponding plugin archives and their transport peers when testing adapters. For registry installs, use the exact versions listed in the [migration guide](./migration-from-v0-0-12-to-v0-0-13.md).

## Advanced application

The advanced example also uses the sibling `@minahasa.js/http-proxy` checkout. From the Minahasa repository root, run `npm ci --prefix ../http-proxy` and `npm run build --prefix ../http-proxy` before installing `example/advanced`.

```sh
npm ci --prefix example/advanced --install-links --strict-peer-deps --ignore-scripts
```

`--install-links` installs copies of the built `file:` packages inside the example. This lets the HTTP proxy resolve the example's core instead of the older core in its own checkout. Rebuild the affected checkouts and rerun the install after changing them.

The advanced entry point exports `localhost`, `tunnelVhost`, and `unknownVhost` through `defineApp()`. It uses a container and module registry to wire user schemas, controller, service, and a router shared between hosts. Middleware adds logging, Helmet, and CORS. Host error handlers format custom errors. The catch-all host returns 502 for unknown names. The localhost route `/` is registered directly before the shared router. `includeUndocumented: false` omits routes without OpenAPI metadata from the specification.

Create the MySQL database configured in `example/advanced/src/core/db.ts` before starting the example. The app collects entities from the module registry with `registerModuleEntities()`. Its `onStartup()` callback initializes TypeORM and synchronizes tables before the CLI constructs Minahasa. Its `onShutdown()` callback closes the pool once active request handlers finish. During a dev reload, the previous version keeps its pool until its handlers finish. See [Server Lifecycle & Events](./server-lifecycle.md#cli-applications).

Keep the advanced example single-process until you move its startup `dataSource.synchronize()` call to a separately coordinated deployment step. Before enabling cluster, set a per-worker `poolSize` in its data source and budget the total across workers and deployments. Each worker runs the app startup callback and owns its own pool. The default example has no explicit pool cap. See [Database pool per worker](./server-lifecycle.md#database-pool-per-worker).

| Method | Route           | Behavior                                                |
| ------ | --------------- | ------------------------------------------------------- |
| GET    | `/`             | Host response.                                          |
| GET    | `/users`        | List users stored in MySQL.                             |
| POST   | `/users`        | Create a user; 201 or 409 for a duplicate email.        |
| GET    | `/users/:id`    | Find a UUID; 404 if absent.                             |
| PATCH  | `/users/:id`    | Update a user's name and email. Returns 204 on success. |
| DELETE | `/users/:id`    | Delete a user; 204 on success.                          |
| GET    | `/openapi.json` | Specification for an enabled host.                      |

The user routes are application routes. Health routes also require explicit application registration. Only the specification endpoint is supplied by the framework when OpenAPI is enabled.

For example, list users and create one on the advanced listener:

```sh
curl http://localhost:3000/users
curl -X POST http://localhost:3000/users -H "Content-Type: application/json" -d '{"name":"Ada","email":"ada@example.test"}'
```

The example's 404 response schema currently declares `message`, while the custom error payload uses `success`, `code`, `error`, and `status`. Account for this difference when using the example as a reference.

## Realtime application

The combined example in `example/realtime` serves WebSocket and Socket.IO on two virtual hosts. In addition to `virtual-host`, install dependencies and build the sibling `ws` and `socket.io` checkouts. Install the example with the command below. The lockfile includes the required transport versions directly and installs local packages as copies, as in the advanced example.

```sh
npm ci --prefix example/realtime --install-links --strict-peer-deps --ignore-scripts
```

See the [realtime example README](https://github.com/bintvn/minahasa/tree/main/example/realtime#readme) for run commands and the [realtime guide](./realtime.md) for single-adapter examples and per-host OpenAPI and AsyncAPI documents.
