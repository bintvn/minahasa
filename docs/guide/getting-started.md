# Getting Started

**MinahasaJS** (`minahasa`) is a lightweight HTTP server and RESTful API framework for Node.js, built in TypeScript on top of `node:http`.

::: warning Development Status
Public APIs may change between `0.x` releases. Check the repository `CHANGELOG.md` for updates to virtual host registration and OpenAPI configuration.
:::

## Requirements

- **Node.js:** `>= 24.15.0`
- **TypeScript:** `7.0+` (recommended for full type inference)

## Installation

The guide describes v0.0.6 (Unreleased). The currently published stable package may not include this CLI workflow. To try the local build, clone the repository and run:

```sh
npm ci
npm run build
npm ci --prefix example/minimal
npm --prefix example/minimal run dev
```

Minahasa supports ESM and CommonJS. The example below uses TypeScript and ESM.
Minahasa installs esbuild for minification. TypeScript applications provide their
own `typescript` and `@types/node` development dependencies. See the
[Build Guide](./minahasa-build.md) for production setup.

## Minimal Setup

Create a router, mount it on a default virtual host, and export the host for the CLI. Exactly one host in the exported collection must have `default: true`.

```ts [src/localhost.router.ts]
import { Router } from 'minahasa';

const localhostRouter = new Router();

localhostRouter.get('/', (request, response) => {
  response.status(200).json({
    success: true,
    host: request.host,
    message: 'Hello world!',
  });
});

export default localhostRouter;
```

```ts [src/localhost.host.ts]
import { VirtualHost } from 'minahasa';
import localhostRouter from './localhost.router.js';

const localhost = new VirtualHost({
  host: 'localhost',
  default: true,
  openapi: {
    enabled: true,
    includeUndocumented: true,
  },
});

localhost.router.add(localhostRouter);
export default localhost;
```

```ts [src/minahasa.ts]
import localhost from './localhost.host.js';

export default {
  localhost,
};
```

Configure the application scripts:

```json [package.json]
{
  "type": "module",
  "scripts": {
    "dev": "minahasa dev -p 3001",
    "build": "minahasa build",
    "generate:openapi": "minahasa generate openapi"
  }
}
```

Run `npm run dev` in the application. The CLI loads the hosts, starts the listener, and watches for changes. From another terminal:

```sh
curl http://localhost:3001/
curl http://localhost:3001/openapi.json
```

The first request returns `{"success":true,"host":"localhost","message":"Hello world!"}`. Port `3001` comes from the example script; the CLI defaults to `3000` when no port is specified.

## Repository Examples

The repository contains TypeScript ESM, JavaScript ESM, and CommonJS applications in `example/`. Each has its own package and scripts. Start with `example/minimal` using the commands above.

## Next Steps

- Learn how to organize modular endpoints with [Virtual Hosts & Routing](/guide/virtual-hosts-and-routing).
- Read and send data with [Request & Response](./request-and-response.md), then compose handlers with [Middleware](./middleware.md).
- Add Standard Schema validation and auto-generated docs in [Validation & OpenAPI](/guide/validation-and-openapi).
- Configure reverse proxies, health checks, and graceful shutdown in [Proxies, Health & Limits](/guide/production-and-operations).
