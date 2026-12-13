# Getting Started

**MinahasaJS** (`minahasa`) is a lightweight HTTP server and RESTful API framework for Node.js, built in TypeScript on top of `node:http`.

::: warning Development Status
Public APIs may change between `0.x` releases. Check the repository `CHANGELOG.md` for updates to virtual host registration and OpenAPI configuration.
:::

## Requirements

- **Node.js:** `>= 24.15.0`
- **TypeScript:** `7.0+` (recommended for full type inference)

## Installation

Install `minahasa` using your preferred package manager:

::: code-group

```bash [npm]
npm install minahasa
```

```bash [pnpm]
pnpm add minahasa
```

```bash [yarn]
yarn add minahasa
```

:::

### Module Formats

Minahasa ships with dual **ESM** and **CommonJS** builds:

::: code-group

```ts [ESM]
import Minahasa from 'minahasa';
```

```js [CommonJS]
const { Minahasa } = require('minahasa');
```

:::

## Minimal Setup

Create virtual hosts with `server.vhost.create()` and register routes, middleware, routers, and handlers on the returned host.

- Set `default: true` to create the fallback host when no hostname matches.
- Requests with no matching host and no fallback host receive `404 Virtual Host Not Found`.

The example below uses the repository's `sample-data.ts` and `errors.ts` alongside a server entry point. For a single-file server, start with the [homepage example](../../index.md).

```ts
import Minahasa from 'minahasa';
import { getPostById, getPosts } from './sample-data.js';
import { NotFoundError } from './errors.js';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
});
const defaultVhost = server.vhost.create({ default: true });

defaultVhost.get('/', (request, response) => {
  response.json({ success: true, message: 'Welcome to MinahasaJS!' });
});

defaultVhost.get('/posts', (_request, response) => {
  response.json({ success: true, data: getPosts() });
});

defaultVhost.get('/posts/:id', (request, response) => {
  const id = request.params.id;
  const data = getPostById(id);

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

## Repository Examples

From the repository root, install the example dependencies.

```sh
npm ci --prefix example
```

Run one example at a time. Both use port 3000.

::: code-group

```sh [Minimal server]
npm --prefix example run dev:minimal
```

```sh [Virtual hosts]
npm --prefix example run dev:vhost
```

:::

The minimal example serves sample users and posts. The virtual host example mounts separate routers and adds middleware, route schemas, and OpenAPI. [Minimal server source](https://github.com/bintvn/minahasa/blob/v0.0.3/example/src/server.minimal.ts) · [Virtual host source](https://github.com/bintvn/minahasa/blob/v0.0.3/example/src/server.vhost.ts)

## Next Steps

- Learn how to organize modular endpoints with [Virtual Hosts & Routing](/guide/virtual-hosts-and-routing).
- Read and send data with [Request & Response](./request-and-response.md), then compose handlers with [Middleware](./middleware.md).
- Add Standard Schema validation and auto-generated docs in [Validation & OpenAPI](/guide/validation-and-openapi).
- Configure reverse proxies, health checks, and graceful shutdown in [Proxies, Health & Limits](/guide/production-and-operations).
