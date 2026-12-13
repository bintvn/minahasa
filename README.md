# MinahasaJS

> **Status:** 🚧 **Under Active Development** — APIs are evolving and not yet recommended for production workloads.

A lightweight HTTP server and RESTful API framework for Node.js, built in TypeScript.

[Documentation](https://minahasajs.bintvn.com/)

[![npm version](https://img.shields.io/npm/v/minahasa.svg?style=flat-square)](https://www.npmjs.com/package/minahasa)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0+-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/)

---

## Why MinahasaJS?

- **Native HTTP core.** Minahasa uses `node:http` and adds virtual hosts, routing, and middleware. The CLI uses Commander. [Virtual Hosts & Routing](./docs/guide/virtual-hosts-and-routing.md) · [Middleware](./docs/guide/middleware.md)
- **TypeScript.** Route schemas infer types for validated requests and JSON responses.
- **ESM and CommonJS** are supported on Node.js `>= 24.15.0`. Use `import Minahasa from 'minahasa'` in ESM or `const { Minahasa } = require('minahasa')` in CommonJS.

---

## Installation

The public API may change between `0.x` releases. For changes to virtual host registration and OpenAPI configuration, see the [changelog](./CHANGELOG.md).

```bash
npm install minahasa
```

See the [installation guide](./docs/guide/getting-started.md#installation) for other package managers and module formats.

---

## Minimal Setup

See [Getting Started](./docs/guide/getting-started.md#minimal-setup) and [the minimal server example](./example/src/server.minimal.ts).

Create hosts with `server.vhost.create()` and register routes, middleware, routers, and handlers on
the returned host. Set `default: true` to create the fallback host. A request with no matching
host or fallback receives `404 Virtual Host Not Found`.

The example uses an application-owned `posts` array and `NotFoundError` class. Use [sample-data.ts](./example/src/sample-data.ts) as `post.ts` and [errors.ts](./example/src/errors.ts) as `errors.ts` to run it with the repository's sample data.

```ts
import Minahasa from 'minahasa';
import { posts } from './post.js';
import { NotFoundError } from './errors.js';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
});
const defaultVhost = server.vhost.create({ default: true });

defaultVhost.get('/', (request, response) => {
  response.json({ success: true, message: 'Welcome to MinahasaJS!' });
});

defaultVhost.get('/posts', (request, response) => {
  response.json({ success: true, data: posts });
});

defaultVhost.get('/posts/:id', (request, response) => {
  const id = request.params.id;
  const data = posts.find((post) => post.id === id);

  if (!data) throw new NotFoundError(`Post with ID ${id} is not found!`);

  response.json({ success: true, data });
});

defaultVhost.onError((error, request, response) => {
  if (error instanceof NotFoundError) {
    response.status(404).json({
      success: false,
      error: error.message,
      code: error.code,
    });

    return;
  }

  console.error(error);

  response
    .status(500)
    .json({ success: false, error: 'Error! Please check console!', code: 'INTERNAL_SERVER_ERROR' });
});

defaultVhost.onNotFound((request, response) => {
  response.status(404).json({
    success: false,
    error: 'Route not found!',
    code: 'ROUTE_NOT_FOUND',
    path: request.path,
  });
});

await server.listen();
```

---

## Trusted proxies

Minahasa uses the socket peer address and the HTTP `Host` header by default. To accept forwarded metadata only from specific proxies, pass a `trustProxy` function.

```ts
const app = new Minahasa({
  trustProxy(address, hop) {
    return (hop === 0 && address === '10.0.0.5') || (hop === 1 && address === '10.0.1.5');
  },
});
```

The socket peer is hop zero. Minahasa walks `X-Forwarded-For` from right to left while each proxy is trusted and uses the first untrusted address, or the leftmost address in a fully trusted chain, as `request.ip`. Configure each proxy to append the address of its incoming peer. The trusted socket peer should set `X-Forwarded-Host` and `X-Forwarded-Proto` to the intended values. Minahasa uses their rightmost entries with a trust function. `trustProxy: true` keeps the legacy behavior of accepting forwarding headers from any connection.

See [Trusted Proxies](./docs/guide/production-and-operations.md#trusted-proxies) for proxy resolution and configuration.

## Readiness and graceful shutdown

Mount `app.readinessHandler` on a virtual host and set `readinessTimeout` in milliseconds to bound the time spent waiting for each dependency check.

```ts
const app = new Minahasa({
  readinessTimeout: 500,
  async readinessCheck(signal) {
    const response = await fetch('http://dependency.internal/health', { signal });
    return response.ok;
  },
});
const host = app.vhost.create({ default: true });
host.get('/readyz', app.readinessHandler);
host.get('/livez', (_request, response) => response.end('alive'));
```

If the deadline expires, the handler returns HTTP 503 and aborts the signal. Pass the signal to dependency clients that support cancellation. Omitting `readinessTimeout` preserves the existing wait for the check to finish.

Call `app.beginDrain()` to make readiness return 503 while the listener continues serving traffic. After the load balancer stops routing new requests to the instance, call `await app.close({ timeout: 5000 })` to wait up to five seconds for active connections. The result has `forced: true` if the deadline caused any connections to be closed.

See [Readiness & Graceful Shutdown](./docs/guide/production-and-operations.md#readiness--graceful-shutdown) for the deployment sequence.

## HTTP limits and request logging

Set `maxBodyBytes` on `new Minahasa()` to change the default 1 MiB limit. A route can override it through its `maxBodyBytes` option. The limit counts bytes read by `request.text()`, `request.json()`, and JSON body validation. Set `http.headersTimeout`, `http.requestTimeout`, and `http.keepAliveTimeout` in milliseconds to tune the Node.js listener.

Each request gets a generated `request.id`, also sent as `X-Request-Id` on framework responses. Set `onRequestEnd` to receive the request ID, method, virtual host, route match, duration, status, and completion reason. The event contains metadata only. `statusCode` is `null` if the connection closes before a response, and it is `408` for a native request timeout response observed after dispatch.

See [Server & Host Options](./docs/guide/configuration.md#server-options) for defaults and constructor options.

## Route validation and OpenAPI

Route options work on `Router` and `VirtualHost`. Supply a Standard Schema v1 provider for any of `params`, `query`, `headers`, `cookies`, `body`, and status-specific `responses`. Install Zod in your application to run the example. The same route can keep the `get(path, ...handlers)` form when it needs only middleware and handlers. [Standard Schema v1](https://standardschema.dev/schema)

See [Validation & OpenAPI](./docs/guide/validation-and-openapi.md) for host options and schema generation.

```ts
import Minahasa, { Router } from 'minahasa';
import { z } from 'zod';

const app = new Minahasa({
  host: '127.0.0.1',
  port: 3000,
});
const host = app.vhost.create({
  host: 'api.example.test',
  openapi: {
    endpoint: '/docs/openapi.json',
    includeUndocumented: false,
    info: { title: 'Users API', version: '1.0.0' },
    servers: [{ url: '/' }],
  },
});
const users = new Router();

users.post('/users/:id', {
  schema: {
    params: z.object({ id: z.string() }),
    query: z.object({ page: z.string().pipe(z.coerce.number<string>().int().positive()) }),
    body: z.object({ name: z.string().min(1) }),
    responses: {
      201: z.object({ id: z.string(), page: z.string().pipe(z.coerce.number<string>()) }),
    },
  },
  openapi: { summary: 'Create a user', operationId: 'createUser' },
  handler(request, response) {
    const { params, query } = request.validated;
    return response.status(201).json({ id: params.id, page: String(query.page) });
  },
});

host.router.add(users, '/api/v1');
await app.listen();
```

For options declared before registration, use `defineRoute({ schema, handler })` to infer the
validated request and response types. If the schema already has a name, the options can also use
`satisfies RouteOptions<typeof schema>`. Use plain `RouteOptions` for metadata and handlers without
a schema. Those handlers receive an empty `request.validated` object.

The selected host serves its own document. With the example running locally, use
`curl -H "Host: api.example.test" http://127.0.0.1:3000/docs/openapi.json`.
Set `openapi: true` in `vhost.create()` for the default `GET /openapi.json`. OpenAPI is off
by default for each host.
With `includeUndocumented: true`, concrete endpoints are discovered unless their route sets
`openapi: false`. With `includeUndocumented: false`, set `openapi: true` or provide metadata to
include an endpoint. `use()` is middleware. `all()` and routes with a `*` segment are skipped by
automatic discovery. Explicitly opting those routes in is a configuration error. OpenAPI detects
ambiguous templates, duplicate operations and duplicate explicit operation IDs. The initial document
and endpoint collisions are checked before the server binds. Route and mount changes refresh that
host’s document on its next access. [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html)

### QUERY, TRACE, and additional HTTP methods

`Router` and `VirtualHost` support `query(path, ...)`, `trace(path, ...)`, and
`route(method, path, ...)` with handler lists or typed route options. `QUERY` accepts a validated
JSON body. `TRACE` requires an explicit handler and forbids request body schemas and content.
Additional methods such as `COPY`, `PROPFIND`, and `PURGE` must be accepted by Node's HTTP parser.
`CONNECT` tunneling and arbitrary methods such as `X-PING` are outside this API.

OpenAPI emits `query`, `trace`, and `additionalOperations.PURGE` for their corresponding routes.
The document types also support reusable media types, streaming `itemSchema`, whole-query
parameters, hierarchical tags, and data/serialized examples. Consumer tooling needs OpenAPI 3.2
support; the existing example SDK retains its previous route coverage.
See [routing](https://minahasajs.bintvn.com/guide/virtual-hosts-and-routing#query-trace-and-additional-methods)
and [OpenAPI metadata](https://minahasajs.bintvn.com/guide/validation-and-openapi#openapi-3-2-metadata-and-http-methods)
for examples and restrictions.

### Manual schemas and standalone generation

Request schemas document the wire input, so `page` in the example is a string in OpenAPI and a
number in the handler. Response schemas document the validated output. Operation metadata adds
descriptions, examples, other responses, security requirements, and extensions. Merge slots are
identified by parameter location and name, response status, and media type. Conflicting schemas or
required flags on the same generated slot cause document generation to fail. A validation-only
provider or a converter that cannot express a section needs explicit manual schemas for that
section. Complex parameter serialization may also require manual metadata. [Standard JSON Schema v1](https://standardschema.dev/json-schema)

```ts
import { Openapi, Router, type StandardSchemaV1 } from 'minahasa';

const textBody: StandardSchemaV1<unknown, string> = {
  '~standard': {
    version: 1,
    vendor: 'my-app',
    validate: (value) =>
      typeof value === 'string' ? { value } : { issues: [{ message: 'Expected a string' }] },
  },
};

const router = new Router().post('/echo', {
  schema: { body: textBody },
  openapi: {
    requestBody: {
      content: { 'application/json': { schema: { type: 'string' }, example: 'hello' } },
    },
  },
  handler(request, response) {
    response.json({ text: request.validated.body });
  },
});

const routes = Openapi.snapshot(router, '/api/v1');
const document = Openapi.generate(routes);
```

To export the document to a file, pass the route snapshot and optional document settings to
`Openapi`. `generateFile()` creates the parent directory if needed.

```ts
await new Openapi(routes, { info: { title: 'Echo API' } }).generateFile('./docs/openapi.json');
```

### Generate OpenAPI from the CLI

Export the configured Minahasa instance as the default export of a setup module. Create the hosts
and register the routes in that module. Import the same instance from a separate server entry
point to call `listen()`.

```ts
// src/app.ts
import Minahasa from 'minahasa';

const app = new Minahasa();
const host = app.vhost.create({ default: true, openapi: true });
host.get('/health', (_request, response) => response.json({ ok: true }));

export default app;
```

```ts
// src/server.ts
import app from './app.js';

await app.listen();
```

Build your app, then run the CLI against the compiled `.js` setup module.

```sh
npx minahasa generate openapi ./dist/app.js
```

The CLI writes one document per active virtual host with OpenAPI enabled. Generation can run
before the HTTP listener starts. See the [virtual host example](./example/src/server.vhost.ts)
for a module that runs as a server when invoked directly and exports its setup when imported.
The CLI uses each host's OpenAPI options and routes. Files go in `openapi/` next to `dist/`, or in the working directory's
`openapi/` when the entry point is outside `dist/`. A default host with an explicit hostname uses
`default-<first-hostname>.json`, and a default host without one uses `default.json`. Other named
hosts use `host-<first-hostname>.json`. Hosts with several names share a single file.

Run `npx minahasa`, `npx minahasa -h`, or `npx minahasa --help` for general help.
Run `npx minahasa generate openapi --help` for OpenAPI generation options.

See the [OpenAPI CLI guide](./docs/guide/openapi-cli.md) for setup, output naming, and troubleshooting.

### HTTP behavior

See [Request & Response](./docs/guide/request-and-response.md) for the request fields, body helpers, and response methods used by route handlers.

- Validation runs when middleware reaches the contracted handler, including when HTTP documentation
  is disabled. Decoded path parameters, repeated query values, lowercase headers and wire cookie
  values are passed to the configured providers. Validation results are available on
  `request.validated` for that handler. Existing request helpers still expose their base values.
- A configured JSON body accepts `application/json` and `application/*+json` media types. It is
  required by default. Set `bodyRequired: false` to validate an empty body as `undefined`. The shared
  body reader applies the configured byte limit. Input failures return structured JSON with a
  location and issue paths.
  Statuses are 400 for invalid input, 413 for oversized bodies, and 415 for unsupported media types.
- With JSON response schemas, the initial response sends with status 200. Use
  `return response.status(201).json(data)` to send with status 201. Each result of `status()`
  holds its own status, including through header and event listener chaining. A discarded
  `status(201)` call leaves the initial response on 200. `json()` and `send(object)` validate
  the input before serializing the provider’s output. The route waits for validation even when the
  handler discards the send promise.
- JSON response schemas support exact statuses 200–599 except 204, 205 and 304. HEAD has no JSON
  response schemas. Use `response.status(204).end()` for a no-content response. Native response
  methods and `send(string | Buffer)` use the selected status without JSON validation.
  `writeHead(code, ...)` commits its explicit code. Middleware, error handlers and routes without
  JSON response schemas use the legacy response helpers.
- Use `onError` to customize error responses. If an unexpected exception remains unhandled and the headers
  are still pending, Minahasa returns generic HTTP 500 JSON.

### Viewer integration

Minahasa serves the OpenAPI JSON. The consumer app owns its viewer, including Porterman.
Remove `docsEndpoint` from your host configuration and pass the JSON URL to the viewer.

Serve a viewer page and the JSON endpoint on the same origin. With the viewer's browser bundle
loaded, pass the URL for the selected host to its initializer. [Scalar](https://github.com/scalar/scalar/blob/main/documentation/guides/api-references/index.md) · [Swagger UI](https://github.com/swagger-api/swagger-ui) · [Redoc](https://redocly.com/docs/redoc)

```js
// Use the initializer for the bundle loaded on this page.
Scalar.createApiReference('#viewer', { url: '/docs/openapi.json' });
SwaggerUIBundle({ dom_id: '#viewer', url: '/docs/openapi.json' });
```

With the Redoc CE 3.x standalone bundle served as an ES module, use its exported initializer.

```js
import { init } from './redoc.standalone.js';

init('/docs/openapi.json', {}, document.querySelector('#viewer'));
```

See [API Reference Viewer Integration](./docs/guide/validation-and-openapi.md#api-reference-viewer-integration) for the viewer options.

## Contributing

Since this project is still in its early architectural phase, major structural changes are underway. Feel free to open an [issue](https://github.com/bintvn/minahasa/issues) to share ideas, report bugs, or discuss API design, or join my [Discord server](https://discord.gg/7PNmMxykSF).

After installing the development dependencies, run these checks from the repository root.

```bash
npm run typecheck
npm run prepublishOnly
```

See [Development Verification](./docs/guide/contributing-and-releases.md#development-verification) for the contributor checks.

## npm releases

The [release workflow](./.github/workflows/release.yml) builds one tarball and checks its SHA-256 before each installation. JavaScript and TypeScript consumers exercise ESM and CommonJS on Linux and Windows. The workflow uploads the tarball, its checksum, the test logs, and the npm advisory reports as run artifacts.

Update `package.json`, `package-lock.json`, and the changelog in the release commit. Run the workflow on a pull request or `main` to verify the candidate before pushing the matching `v<version>` tag. The tag run publishes its tested tarball after the matrix passes. Configure npm Trusted Publishing for `release.yml` and the `npm` GitHub environment with direct publishing enabled. [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)

See the [npm release guide](./docs/guide/contributing-and-releases.md#npm-release-workflow) for the release sequence.

---

## License

MIT © [Bintan](https://bintvn.com)
