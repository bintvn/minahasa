---
description: Define virtual hosts, mount routers, and register HTTP routes with path parameters, validation, and OpenAPI metadata.
---

# Virtual Hosts & Routing

Minahasa provides composable **Routers** (`Router`) and supports multiple hostnames through the `@minahasa.js/virtual-host` plugin. Snippets using `apiHost`, `defaultHost`, or `users` extend the declarations in the first two sections. Merge their imports in the same module. Examples that declare a new `host` are independent alternatives.

The core exports `Application` and the `ApplicationOptions` type. An `Application` holds routes, middleware, router mounts, schemas, and documentation configuration without hostname settings. The plugin's `VirtualHost` extends `Application` with host-specific options and lifecycle.

## Creating Virtual Hosts

Plugin `0.0.1` supports Minahasa `^0.0.13 || 0.0.14`. Once both versions are on npm, install them together. For local archives, see [Repository Examples](./examples.md#installation-from-package-archives).

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14 "@minahasa.js/virtual-host@0.0.1"
```

For a standalone server, register hosts with a manager and pass it to `Minahasa`:

```ts
import { Minahasa } from 'minahasa';
import { VirtualHost, VHostManager } from '@minahasa.js/virtual-host';

const defaultHost = new VirtualHost({ default: true });
const apiHost = new VirtualHost({ host: ['api.example.test', 'api.internal.test'] });
const manager = new VHostManager();
manager.add(defaultHost);
manager.add(apiHost);

const server = new Minahasa({ port: 3000 }, manager);
// Register routes and routers before starting the server.
await server.listen();
```

The manager requires exactly one default host at startup. It handles requests that match no registered hostname. Exact aliases take priority over wildcard aliases, followed by `*` and then the default host. If registrations later change and no host matches, the server returns `404 Virtual Host Not Found`.

See [Virtual Host Management](./virtual-host-management.md) for alias matching and runtime changes.

## Mounting Routers

Group related endpoints into a `Router` and mount it onto a virtual host with a path prefix via `host.router.add()`:

```ts
import { Router } from 'minahasa';

const users = new Router();

users.get('/', (_request, response) => {
  response.json({ users: [] });
});

users.get('/:id', (request, response) => {
  response.json({ id: request.params.id });
});

apiHost.router.add(users, '/api/v1/users');
```

### Managing mounts

`host.router.delete(router)` removes every mount of that router on the host. `disable(router)` and `enable(router)` change every matching mount and return whether the router was found. A disabled mount returns 503 for a matching request by default. A stopped host also returns 503.

```ts
users.onDisabled((_request, response) => response.status(503).json({ error: 'Unavailable' }));
apiHost.router.disable(users);
apiHost.router.enable(users);
```

`router.getDisabledHandler()` returns the configured handler or `null`. `router.matches(request, prefix)` tests for a match and populates matched request parameters. `router.getRoutes()` returns registered routes; prefer `router.getRouteDescriptors(prefix)` and `host.getRouteDescriptors()` for route documentation. The host descriptors omit disabled mounts.

## Defining Routes

Routes can be registered in two forms on `Router`, `Application`, and `VirtualHost`:

1. **Handler list form:** `get(path, ...handlers)` when you only need middleware and handlers.
2. **Options object form:** `post(path, { schema, openapi, maxBodyBytes, handler })` when configuring validation, OpenAPI metadata, or per-route limits.

All three provide these registration methods:

| Methods                                 | Purpose                                                   |
| --------------------------------------- | --------------------------------------------------------- |
| `get`, `post`, `put`, `patch`, `delete` | Register the corresponding HTTP method.                   |
| `options`, `head`, `query`, `trace`     | Register the named HTTP method. Register HEAD explicitly. |
| `all`                                   | Match any routed method.                                  |
| `route`                                 | Register a supported method by name.                      |
| `use`                                   | Register middleware, optionally under a path prefix.      |

Patterns support named segments such as `:id` and a `*` segment. Middleware prefixes match the prefix itself and paths below it. Minahasa normalizes trailing slashes and runs layers in registration order.

### Route order and OpenAPI

OpenAPI gives a concrete path precedence over a matching template. To make Minahasa dispatch in that order, register `GET /items/latest` before `GET /items/:id`.

```ts
import { Router } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';

const host = new VirtualHost({ default: true, openapi: true });
const items = new Router();

items.get('/latest', (_request, response) => {
  response.json({ id: 'item-42' });
});

items.get('/:id', (request, response) => {
  response.json({ id: request.params.id });
});

host.router.add(items, '/items');
```

If the routes belong to separate routers, mount the router containing the concrete route first. Include each mount prefix when checking whether two paths overlap.

When generating a host document, Minahasa reports a conflict if an earlier template can intercept a documented concrete route for the same HTTP method. A route hidden with `openapi: false` can still match, and a disabled mount can still return its disabled response. The standalone `Openapi.generate()` checks the supplied descriptors in order. Public `host.getRouteDescriptors()` omits disabled mounts.

### QUERY, TRACE, and Additional Methods

Both `Router` and `VirtualHost` expose `query(path, ...)`, `trace(path, ...)`, and `route(method, path, ...)`. These methods support the same handler lists, middleware, schema inference, OpenAPI metadata, and body limits as the existing helpers.

```ts
import { Router, cors } from 'minahasa';
import { z } from 'zod';

const records = new Router();
records.use(cors({ methods: ['GET', 'POST', 'QUERY', 'PURGE'] }));
records.query('/records', {
  maxBodyBytes: 16_384,
  schema: {
    body: z.object({ search: z.string() }),
    responses: { 200: z.object({ search: z.string() }) },
  },
  handler(request, response) {
    return response.json({ search: request.validated.body.search });
  },
});
records.trace('/diagnostic', (_request, response) => response.end('Diagnostic endpoint'));
records.route('PURGE', '/cache', (_request, response) => response.status(204).end());
apiHost.router.add(records, '/api');
```

`QUERY` accepts a validated JSON body. `TRACE` requires an explicit handler and cannot declare `schema.body`, `bodyRequired`, or OpenAPI `requestBody`. TRACE requests with positive `Content-Length` or any `Transfer-Encoding` receive `400` with connection closure before application middleware runs. A literal `route('HEAD', ...)` has the same response schema restrictions as `head()`.

Additional methods must match the uppercase spelling in the running Node version's `node:http.METHODS`, such as `COPY`, `PROPFIND`, and `PURGE`. Registration rejects unsupported methods such as `X-PING`, lowercase names, internal `ALL`/`USE` markers, and `CONNECT`. CONNECT tunneling uses a separate Node transport event and is not exposed by this routing API. The minimum Node version remains 24.15.0.

CORS defaults remain unchanged. Add `QUERY` or additional methods to the `methods` option for cross-origin browser requests. Test TRACE using an HTTP client that permits that method; browser Fetch forbids TRACE.

### Standalone Route Definitions

When declaring route options before registration, use `defineRoute({ schema, handler })` to preserve full type inference for `request.validated` and response payloads:

```ts
import { defineRoute, type RouteOptions } from 'minahasa';
import { z } from 'zod';

const createItemRoute = defineRoute({
  schema: {
    body: z.object({ title: z.string().min(1) }),
    responses: {
      201: z.object({ id: z.string(), title: z.string() }),
    },
  },
  handler(request, response) {
    return response.status(201).json({
      id: '1',
      title: request.validated.body.title,
    });
  },
});
```

- If your schema object already has a named type, you can also type options using `satisfies RouteOptions<typeof schema>`.
- Use plain `RouteOptions` for metadata and handlers without a schema; those handlers receive an empty `request.validated` object.

## Serving directories and SPAs

Mount a public directory on a virtual host with `host.serveDir(prefix, root, options?)`. A relative filesystem root resolves from the working directory when you call `serveDir()`.

```ts
const host = new VirtualHost({ default: true });

host.get('/api/health', (_request, response) => response.json({ ok: true }));
host.serveDir('/', './web/dist', { spa: true, listing: false, exclude: ['/api'] });
host.serveDir('/files', './public-files');
```

- `GET` streams regular files from disk and supports byte ranges. `HEAD` sends the headers only.
- A directory URL redirects to its trailing-slash form. Minahasa serves `index.html` when present. Use `index` with a filename or an array to set the search order. Without an index, Minahasa streams an HTML listing. Set `listing: false` to disable it.
- `mediaPlayback` defaults to `true`. Audio and video rows offer **Play** to open a full-screen player with a **Download** button. Other file rows offer **Download**. Set `mediaPlayback: false` to download audio and video as well.
- `spa: true` serves the mount's index for missing extensionless URLs when the client explicitly accepts `text/html`. Serve the build output of your SPA. Set the application's asset and router base paths to match the mount prefix when deploying below `/`.
- Middleware, routes, and OpenAPI run before static serving. The most specific static prefix handles its subtree, and misses continue to `onNotFound`. Use `exclude` to reserve absolute URL prefixes such as `/api` from a mount.
- Point the mount at a directory of public content. Static serving hides dotfiles and blocks links that resolve outside the directory.

### Video pages and search indexing

Minahasa renders a canonical URL and description for directory listings. When `mediaPlayback` is enabled, a video at `/files/demo.mp4` also has a watch page at `/files/demo.mp4?watch=1`. The listing links to the watch page and opens the full-screen preview on a regular click. The watch page includes a player in its initial HTML and streams from `/files/demo.mp4`.

For a custom title, description, or thumbnail, place `.demo.mp4.json` beside `demo.mp4`. Relative thumbnail URLs resolve from the video's directory. Minahasa includes `VideoObject` structured data when a thumbnail URL and the original publication date are available.

```json
{
  "title": "Minahasa demo",
  "description": "Walkthrough of a Minahasa project.",
  "thumbnailUrl": "./demo.webp",
  "uploadDate": "2026-12-15T10:00:00+08:00"
}
```

## HTTP Request & Response Behavior

See [Request & Response](./request-and-response.md) for the underlying HTTP helpers and [Middleware](./middleware.md) for handler order.

### Input Validation & Body Parsing

- Validation runs when middleware reaches the contracted handler, even when HTTP OpenAPI documentation is disabled.
- Decoded path parameters, repeated query values, lowercase headers, and wire cookie values are passed to the configured schema providers.
- Validated outputs are exposed on `request.validated`, while existing request helpers continue exposing their base values.
- A configured JSON body accepts `application/json` and `application/*+json` media types and is **required by default**. Set `bodyRequired: false` to validate an empty body as `undefined`.
- Input failures return structured JSON containing the error location and issue paths:
  - `400` — Invalid input
  - `413` — Oversized request body
  - `415` — Unsupported media type

### JSON Response Schemas & Status Codes

- When JSON response schemas are configured, the initial response defaults to status `200`.
- Use `return response.status(201).json(data)` to send a different status code. Each `status()` call holds its own status across header and event listener chaining; a discarded `status(201)` call leaves the response on `200`.
- `json()` and `send(object)` validate the payload before serializing the provider's output, and the route awaits validation even if the handler discards the send promise.
- JSON response schemas support exact HTTP statuses `200`–`599` except `204`, `205`, and `304`.
- `HEAD` routes do not use JSON response schemas.
- Use `response.status(204).end()` for no-content responses.
- Native response methods, `send(string | Buffer)`, and `writeHead(code, ...)` commit their explicit status without JSON schema validation.
- Middleware, error handlers, and routes without JSON response schemas use the standard response helpers.

### Custom Error & Not Found Handlers

Register `onError` and `onNotFound` per virtual host to standardize error responses:

```ts
defaultHost.onError((error, _request, response) => {
  console.error(error);
  response.status(500).json({
    success: false,
    error: 'Internal Server Error',
  });
});

defaultHost.onNotFound((request, response) => {
  response.status(404).json({
    success: false,
    error: 'Route not found!',
    path: request.path,
  });
});
```

If an unexpected exception remains unhandled and response headers are still pending, Minahasa automatically returns a generic HTTP `500` JSON response.
