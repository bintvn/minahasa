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

Below is a complete starter server using application-owned `posts` data and a custom `NotFoundError` class (matching `example/src/server.minimal.ts` in the repository):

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

## Next Steps

- Learn how to organize modular endpoints with [Virtual Hosts & Routing](/guide/virtual-hosts-and-routing).
- Add Standard Schema validation and auto-generated docs in [Validation & OpenAPI](/guide/validation-and-openapi).
- Configure reverse proxies, health checks, and graceful shutdown in [Proxies, Health & Limits](/guide/production-and-operations).
