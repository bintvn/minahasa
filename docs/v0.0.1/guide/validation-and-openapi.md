# Validation & OpenAPI

Minahasa integrates with [Standard Schema v1](https://standardschema.dev/schema) providers (such as Zod) to validate requests and responses at runtime and generate [OpenAPI 3.1.2](https://spec.openapis.org/oas/v3.1.2.html) specifications.

## Route Validation & Host OpenAPI Setup

Supply a Standard Schema v1 provider for any combination of `params`, `query`, `headers`, `cookies`, `body`, and status-specific `responses`:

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

Fetch the generated OpenAPI JSON document for that virtual host:

```bash
curl -H "Host: api.example.test" http://127.0.0.1:3000/docs/openapi.json
```

### Discovery & Host Options

- OpenAPI generation is **disabled by default** on each virtual host.
- Pass `openapi: true` in `vhost.create()` to serve the specification at the default `GET /openapi.json` endpoint.
- **`includeUndocumented: true`:** Concrete endpoints are discovered automatically unless a route sets `openapi: false`.
- **`includeUndocumented: false`:** Only routes with `openapi: true` or explicit `openapi` metadata are included.
- `use()` middleware is ignored. `all()` routes and routes containing a `*` segment are skipped by automatic discovery (explicitly opting them in throws a configuration error).
- Minahasa validates ambiguous path templates, duplicate operations, and duplicate explicit `operationId` values before the server binds. Route or router mount changes refresh that host's OpenAPI document on its next access.

## Manual Schemas & Standalone Generation

Request schemas document wire input (for example, `page` is a string on the wire in OpenAPI and coerced to a number in the handler), while response schemas document validated output.

When using a validation-only Standard Schema provider or complex parameter serialization, supply explicit JSON Schema metadata via `openapi` ([Standard JSON Schema v1](https://standardschema.dev/json-schema)):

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

To write the generated document directly to disk (creating parent directories if needed):

```ts
await new Openapi(routes, { info: { title: 'Echo API' } }).generateFile('./docs/openapi.json');
```

## Generating OpenAPI from the CLI

Separate your app setup from your listener entry point so the Minahasa CLI can inspect your virtual hosts without starting the HTTP server:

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

Compile your TypeScript project, then run the CLI against the compiled `.js` module:

```bash
npx minahasa generate openapi ./dist/app.js
```

### Output File Naming

- Files are written to `openapi/` next to `dist/` (or `./openapi/` in the current working directory if the entry point is outside `dist/`).
- A default host without a hostname writes to `default.json`.
- A default host with an explicit hostname writes to `default-<first-hostname>.json`.
- Named virtual hosts write to `host-<first-hostname>.json` (hosts with multiple aliases share a single file).

Run `npx minahasa --help` or `npx minahasa generate openapi --help` for full CLI flags.

## API Reference Viewer Integration

Serve an HTML viewer page on the same origin as your OpenAPI JSON endpoint and pass the endpoint URL to your preferred UI library:

::: code-group

```js [Scalar]
Scalar.createApiReference('#viewer', { url: '/docs/openapi.json' });
```

```js [Swagger UI]
SwaggerUIBundle({ dom_id: '#viewer', url: '/docs/openapi.json' });
```

```js [Redoc CE 3.x]
import { init } from './redoc.standalone.js';

init('/docs/openapi.json', {}, document.querySelector('#viewer'));
```

:::
