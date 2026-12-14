# Validation & OpenAPI

Minahasa integrates with [Standard Schema v1](https://standardschema.dev/schema) providers (such as Zod) to validate requests and responses at runtime and generate [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html) specifications.

OpenAPI generation validates metadata for the generator API, CLI export, and virtual-host startup. Give each top-level tag a unique name and choose either `info.license.identifier` or `info.license.url`. Component names can use ASCII letters, digits, periods, underscores, and hyphens. Supply a valid URI reference for `info.termsOfService`, such as a full URL or a path relative to the OpenAPI document, or omit the field.

Choose a [parameter style allowed for its location](https://spec.openapis.org/oas/v3.2.1.html#style-values). For example, use `simple` for a header parameter and `form` for a query parameter. This check also applies to parameters referenced within the document, including those used by webhooks and reusable path items.

If the input schema identifies a repeated query parameter, both `?tag=a` and `?tag=a&tag=b` produce arrays in `request.validated.query`. The raw `request.query.tag` is a string for one value and an array for repeated values. The same validation applies to hosts with OpenAPI disabled.

Register concrete routes such as `GET /items/latest` before overlapping templates such as `GET /items/:id`. Minahasa dispatches in registration order, and OpenAPI gives the concrete path precedence. Generation reports a conflict if an earlier template can intercept the documented operation, including templates mounted under a prefix or hidden with `openapi: false`. A disabled mount can also intercept the request and return its disabled response. For routes in separate mounted routers, place the router with the concrete route first.

## Route Validation & Host OpenAPI Setup

Supply a Standard Schema v1 provider for any combination of `params`, `query`, `headers`, `cookies`, `body`, and status-specific `responses`:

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

Fetch the generated OpenAPI JSON document for that virtual host:

```bash
curl -H "Host: api.example.test" http://127.0.0.1:3000/docs/openapi.json
```

### Discovery & Host Options

- OpenAPI generation is **disabled by default** on each virtual host.
- Pass `openapi: true` to `new VirtualHost()` to serve the specification at the default `GET /openapi.json` endpoint.
- **`includeUndocumented: true` (default when enabled):** Concrete endpoints are discovered automatically unless a route sets `openapi: false`.
- **`includeUndocumented: false`:** Only routes with `openapi: true` or explicit `openapi` metadata are included.
- `use()` middleware is ignored. `all()` routes and routes containing a `*` segment are skipped by automatic discovery (explicitly opting them in throws a configuration error).
- The endpoint handles a literal GET path. Application routes run before the OpenAPI endpoint, so avoid registering a conflicting path. The generated document is cached and refreshed when routes or mounts change.
- Minahasa validates ambiguous path templates, duplicate operations, and duplicate explicit `operationId` values before the server binds. Route or router mount changes refresh that host's OpenAPI document on its next access.

## OpenAPI 3.2 Metadata and HTTP Methods

Every generated document declares `openapi: "3.2.1"`. `QUERY` and `TRACE` routes produce the fixed `query` and `trace` fields. Additional methods retain their spelling under `additionalOperations`:

```json
{
  "paths": {
    "/api/records": { "query": { "responses": { "default": { "description": "Response" } } } },
    "/api/diagnostic": { "trace": { "responses": { "default": { "description": "Response" } } } },
    "/api/cache": {
      "additionalOperations": {
        "PURGE": { "responses": { "default": { "description": "Response" } } }
      }
    }
  }
}
```

See [HTTP routing](./virtual-hosts-and-routing.md#query-trace-and-additional-methods) for registration and body restrictions. Additional operations share the same path, operation, and `operationId` conflict checks as other endpoints.

Host and standalone options support `$self`, named servers, tag `summary`/`parent`/`kind`, and reusable `components.mediaTypes`. Parent tags must exist and cannot form cycles. A response may provide `summary` without `description`, including through a component reference. Examples support `dataValue` and `serializedValue`; `dataValue` is literal payload data, including any property named `$ref`.

```ts
const host = new VirtualHost({
  default: true,
  openapi: {
    $self: '/openapi.json',
    servers: [{ url: '/', name: 'primary' }],
    tags: [
      { name: 'api', summary: 'API', kind: 'nav' },
      { name: 'events', parent: 'api' },
    ],
    components: {
      mediaTypes: {
        Events: { itemSchema: { type: 'object', properties: { id: { type: 'string' } } } },
      },
    },
  },
});
host.get('/events', {
  openapi: {
    tags: ['events'],
    responses: {
      200: {
        summary: 'Event stream',
        content: { 'application/x-ndjson': { $ref: '#/components/mediaTypes/Events' } },
      },
    },
  },
  handler(_request, response) {
    response.setHeader('Content-Type', 'application/x-ndjson').end('{"id":"1"}\n');
  },
});
```

`itemSchema` describes each item of a sequential media type. `prefixEncoding` and `itemEncoding` describe positional multipart encoding; nested `OpenapiEncoding` objects support the same fields. Encoding by name cannot be combined with positional encoding. These fields describe the contract; they do not add a runtime streaming codec.

A parameter with `in: 'querystring'` describes the whole query string and must supply exactly one content entry. It cannot coexist with named `query` parameters or `schema.query`:

```ts
host.get('/filter', {
  openapi: {
    parameters: [
      {
        name: 'filters',
        in: 'querystring',
        content: {
          'application/x-www-form-urlencoded': {
            schema: { type: 'object', properties: { search: { type: 'string' } } },
          },
        },
      },
    ],
  },
  handler(request, response) {
    response.json(request.query);
  },
});
```

`querystring` requires content instead of schema/style serialization fields. Runtime query parsing remains unchanged. Local media type references used with schema providers must resolve to complete, matching schemas. External references remain documentation-only when provider merging requires a local schema.

Consumer tools must support OpenAPI 3.2. No output target for OpenAPI 3.1 is provided.

Host OpenAPI options also accept `components.schemas`, responses, parameters, security schemes, security requirements, callbacks, links, `externalDocs`, and `jsonSchemaDialect`. Local and external references describe the contract; where a schema provider must be merged with a reference, the local schema must resolve and agree with the generated schema. Manual metadata documents behavior and does not itself validate requests.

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

Export the configured hosts from the entry point and compile TypeScript before running the CLI. The CLI detects the entry point without an argument.

```bash
npx minahasa generate openapi
```

### Output File Naming

The CLI writes one JSON document per active virtual host with OpenAPI enabled. An unnamed default host writes to `default.json`. See the [OpenAPI CLI guide](./openapi-cli.md#output) for the full output and naming rules.

## API Reference Viewer Integration

Remove `docsEndpoint` from your host configuration when upgrading; the legacy option is ignored. Host Porterman or another viewer in your consumer app and point it to the OpenAPI JSON endpoint.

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
