---
description: Run the repository examples, from minimal TypeScript and JavaScript servers to the advanced modular application.
---

# Repository Examples

Each example has its own package and depends on the local framework. From the repository root, build the framework and install an example before running it:

```sh
npm ci
npm run build
npm ci --prefix example/minimal
npm --prefix example/minimal run dev -- --port 3001
```

Use the same install and dev commands with another example directory. Pass the port shown below to match the requests in this guide. Each example configures port `3000` by default. Run `npm run build` followed by `npm start` from an example directory to test its production build.

| Directory                  | Format              | Dev port | Entry point       |
| -------------------------- | ------------------- | -------: | ----------------- |
| `example/minimal`          | TypeScript ESM      |     3001 | `src/minahasa.ts` |
| `example/advanced`         | TypeScript ESM      |     3000 | `src/minahasa.ts` |
| `example/minimal-commonjs` | JavaScript CommonJS |     3002 | `app/minahasa.js` |
| `example/minimal-esmjs`    | JavaScript ESM      |     3003 | `app/minahasa.js` |

All examples provide `dev`, `build`, `start`, and `generate:openapi` scripts. TypeScript examples also provide `typecheck`. The minimal TypeScript example serves `GET /` and `GET /openapi.json`:

```sh
curl http://localhost:3001/
curl http://localhost:3001/openapi.json
```

Both JavaScript examples export `localhost` and `devTunnelHost`: CommonJS uses `module.exports`, and ESM uses a default export. Each host mounts its own router with `GET /`. To test tunnel routing locally, send its configured hostname in the `Host` header:

```sh
curl -H "Host: chnwsrwm-3000.asse.devtunnels.ms" http://localhost:3002/
```

Use port `3003` for the equivalent ESM request.

## Advanced application

The advanced example uses the local `@minahasa.js/http-proxy` package. From the Minahasa repository root, build the framework, then run `npm ci --prefix ../@minahasa.js/http-proxy` and `npm run build --prefix ../@minahasa.js/http-proxy` before installing `example/advanced`.

The advanced entry point exports `localhost`, `tunnelVhost`, and `unknownVhost` through `defineApp()`. It uses a container and module registry to wire user schemas, controller, service, and a router shared between hosts. Middleware adds logging, Helmet, and CORS. Host error handlers format custom errors. The catch-all host returns 502 for unknown names. The localhost route `/` is registered directly before the shared router. `includeUndocumented: false` omits routes without OpenAPI metadata from the specification.

Create the MySQL database configured in `example/advanced/src/core/db.ts` before starting the example. The app collects entities from the module registry with `registerModuleEntities()`. Its `onStartup()` callback initializes TypeORM and synchronizes tables before the CLI constructs Minahasa. Its `onShutdown()` callback closes the pool once active request handlers finish. During a dev reload, the previous version keeps its pool until its handlers finish. See [Server Lifecycle & Events](./server-lifecycle.md#cli-applications).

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
