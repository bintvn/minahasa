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
- **ESM and CommonJS** are supported on Node.js `>= 24.15.0`. Use `import { VirtualHost } from 'minahasa'` in ESM or `const { VirtualHost } = require('minahasa')` in CommonJS.

---

## Installation

The public API may change between `0.x` releases. For changes to virtual host registration and OpenAPI configuration, see the [changelog](./CHANGELOG.md).

This guide describes v0.0.6 (Unreleased); the published stable package may not include the CLI workflow. To try the local build from the repository root:

```sh
npm ci
npm run build
npm ci --prefix example/minimal
npm --prefix example/minimal run dev
```

Installing a Minahasa version with the build CLI also installs esbuild for minification.
TypeScript applications supply `typescript` and `@types/node` as development dependencies.

See [Getting Started](./docs/guide/getting-started.md) for application setup and
the [Build Guide](./docs/guide/minahasa-build.md) for production builds.

---

## Minimal Setup

Create a router, mount it on a default virtual host, and export the host for the CLI. The [minimal example](./example/minimal/) contains the complete files and scripts.

```ts [src/localhost.router.ts]
import { Router } from 'minahasa';

const localhostRouter = new Router();
localhostRouter.get('/', (request, response) => {
  response.status(200).json({ success: true, host: request.host, message: 'Hello world!' });
});
export default localhostRouter;
```

```ts [src/localhost.host.ts]
import { VirtualHost } from 'minahasa';
import localhostRouter from './localhost.router.js';

const localhost = new VirtualHost({ host: 'localhost', default: true, openapi: true });
localhost.router.add(localhostRouter);
export default localhost;
```

```ts [src/minahasa.ts]
import localhost from './localhost.host.js';
export default { localhost };
```

Run `npm run dev` in the application, then request `http://localhost:3001/` for the minimal example. The CLI defaults to port 3000; the example script selects 3001. Exactly one exported host must be the default host.

## Trusted proxies

The development CLI sets `trustProxy: true`. The underlying server defaults to `false` and supports a predicate for trusted peers. See [Trusted Proxies](./docs/guide/production-and-operations.md#trusted-proxies). Do not expose the development server as a production deployment.

## Readiness and graceful shutdown

The underlying server has readiness and draining primitives, but the development CLI does not expose their configuration or register health routes. See [Readiness & Graceful Shutdown](./docs/guide/production-and-operations.md#readiness-graceful-shutdown).

## HTTP limits and request logging

The default body limit is 1 MiB, and individual routes can override it with `maxBodyBytes`. The underlying server also supports timeout and request completion hooks; these are not CLI host options. See [HTTP Limits & Request Logging](./docs/guide/production-and-operations.md#http-limits-request-logging).

## Route validation and OpenAPI

Route options work on `Router` and `VirtualHost`. Supply a Standard Schema v1 provider for any of `params`, `query`, `headers`, `cookies`, `body`, and status-specific `responses`. Install Zod in your application to run the example. The same route can keep the `get(path, ...handlers)` form when it needs only middleware and handlers. [Standard Schema v1](https://standardschema.dev/schema)

See [Validation & OpenAPI](./docs/guide/validation-and-openapi.md) for host options and schema generation.

```ts
import { Router, VirtualHost } from 'minahasa';
import { z } from 'zod';

const host = new VirtualHost({
  host: 'api.example.test',
  default: true,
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
export default { host };
```

For options declared before registration, use `defineRoute({ schema, handler })` to infer the
validated request and response types. If the schema already has a name, the options can also use
`satisfies RouteOptions<typeof schema>`. Use plain `RouteOptions` for metadata and handlers without
a schema. Those handlers receive an empty `request.validated` object.

The selected host serves its own document. With the example running locally, use
`curl -H "Host: api.example.test" http://127.0.0.1:3000/docs/openapi.json`.
Set `openapi: true` in `new VirtualHost()` for the default `GET /openapi.json`. OpenAPI is off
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
support.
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

Export the host collection as shown above. Build TypeScript before generating documents:

```sh
npx minahasa build
npx minahasa generate openapi
```

The CLI detects the entry point and generates one document per active host with OpenAPI enabled, without opening a listener. The minimal example writes `openapi/default-localhost.json`. See the [OpenAPI CLI guide](./docs/guide/openapi-cli.md).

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

The current checkout has no release workflow at `.github/workflows/release.yml`. Verify the publication mechanism and permissions before releasing. See [npm Release Workflow](./docs/guide/contributing-and-releases.md#npm-release-workflow) for local checks and preparation.

---

## License

MIT © [Bintan](https://bintvn.com)
