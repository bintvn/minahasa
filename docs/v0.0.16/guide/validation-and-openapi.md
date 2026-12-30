---
description: Validate route requests and responses with Standard Schema and generate OpenAPI 3.2.1 documents.
---

# Validation & OpenAPI

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

Minahasa integrates with [Standard Schema v1](https://standardschema.dev/schema) providers (such as Zod) to validate requests and responses at runtime and generate [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1.html) specifications.

## Route Validation & Host OpenAPI Setup

Supply a Standard Schema v1 provider for any combination of `params`, `query`, `headers`, `cookies`, `body`, and status-specific `responses`. Install `zod` and the dependencies in [Virtual Host Management](./virtual-host-management.md) for this example.

```ts
import { Router } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';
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
- Before the server binds, Minahasa checks for equivalent path templates, duplicate operations, and duplicate explicit `operationId` values. It also reports a conflict when an earlier templated route matches the method and path of a documented concrete route. See [Route order and OpenAPI](./virtual-hosts-and-routing.md#route-order-and-openapi) for the registration order that resolves the conflict.

### Repeated Query Parameters

Declare an array in `schema.query` to validate a query parameter sent as repeated keys. This example uses the `host` and `z` from the setup above.

```ts
host.get('/items', {
  schema: { query: z.object({ tag: z.array(z.string()) }) },
  openapi: true,
  handler(request, response) {
    response.json({ tags: request.validated.query.tag });
  },
});
```

| Request              | `request.query.tag` | Validation result                          |
| -------------------- | ------------------- | ------------------------------------------ |
| `/items?tag=a`       | `'a'`               | `request.validated.query.tag = ['a']`      |
| `/items?tag=a&tag=b` | `['a', 'b']`        | `request.validated.query.tag = ['a', 'b']` |
| `/items`             | `undefined`         | `400 Bad Request`                          |

Use `z.array(z.string()).optional()` to accept an omitted `tag`. Minahasa applies the same validation when OpenAPI is disabled. Validation-only providers and ambiguous input schemas, such as a union of a string and a string array, receive the parsed query value as-is.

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

### Metadata Validation

The standalone generator, CLI export, and virtual-host startup validate these rules when generating a document.

- Give each top-level tag a unique name.
- Use `info.license.identifier` for an SPDX expression or `info.license.url` for a license link. Set at most one of these fields.
- Use ASCII letters, digits, periods, underscores, or hyphens in component names.
- If you set `info.termsOfService`, use a valid URI reference. Relative references such as `./terms` resolve against the OpenAPI document's base URI.
- Choose a [parameter style allowed for its location](https://spec.openapis.org/oas/v3.2.1.html#style-values). For example, use `simple` for headers and `form` for query parameters. Minahasa checks directly declared parameters and locally resolved `$ref` parameters, including those in webhooks and reusable path items.

```ts
const host = new VirtualHost({
  default: true,
  openapi: {
    $self: '/openapi.json',
    info: { termsOfService: './terms' },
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

## Named schema models

Use Zod's `.meta({ 'x-minahasa-model': 'User' })` to publish a JSON request or response schema as `components.schemas.User`. Viewers such as Scalar list named components in **Models**. The same model can appear on its own or inside an array.

```ts
import { Router } from 'minahasa';
import { z } from 'zod';

const User = z.object({ id: z.uuid(), name: z.string() }).meta({
  'x-minahasa-model': 'User',
});

const user = { id: 'ca3d8e85-f8ba-4e79-9f67-9f560d060237', name: 'Ana' };
const router = new Router();

router.get('/users/:id', {
  schema: { responses: { 200: User } },
  handler(_request, response) {
    response.json(user);
  },
});

router.get('/users', {
  schema: { responses: { 200: z.array(User) } },
  handler(_request, response) {
    response.json([user]);
  },
});
```

Both responses reference the same `User` component. For the list response, the reference is in the array's `items`. If a request and response convert to different JSON Schemas, use distinct model names such as `CreateUserInput` and `User`. Component names are case-sensitive and can contain letters, digits, dots, underscores, and hyphens.

Other Standard JSON Schema providers can opt in by emitting an `x-minahasa-model` string on the schema they want to publish.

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

Export the application or configured hosts from the entry point and compile TypeScript before running the CLI. The CLI detects the entry point without an argument.

```bash
npx minahasa generate openapi
```

### Output File Naming

The CLI writes `default.json` for a single application with OpenAPI enabled, or one JSON document per active virtual host. An unnamed default host also writes to `default.json`. See the [OpenAPI CLI guide](./openapi-cli.md#output) for the full output and naming rules.

## API Reference Viewer Integration

Remove `docsEndpoint` from your host configuration when upgrading; the legacy option is ignored. Host Porterman or another viewer in your consumer app and point it to the OpenAPI JSON endpoint.

These browser-side integration fragments assume an HTML element `<div id="viewer"></div>` and that you have loaded the named viewer library. They are not Minahasa server entry points. For the Redoc module example, serve the library file at `./redoc.standalone.js`. Serve the viewer page on the same origin as your OpenAPI JSON endpoint:

Load the scripts and any required styles using the selected viewer's installation instructions: [Scalar](https://scalar.com/products/api-references/integrations/html-js), [Swagger UI](https://swagger.io/docs/open-source-tools/swagger-ui/usage/installation/), or [Redoc CE](https://redocly.com/docs/redoc/deployment/html). The Redoc fragment belongs in a module script.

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
