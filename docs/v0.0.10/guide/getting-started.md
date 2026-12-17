---
description: Install Minahasa, define your first virtual host and router, and run the application in development or production.
---

# Getting Started

**MinahasaJS** (`minahasa`) is a lightweight HTTP server and RESTful API framework for Node.js, built in TypeScript on top of `node:http`.

::: warning Development Status
Public APIs may change between `0.x` releases. Check the repository `CHANGELOG.md` for updates to virtual host registration and OpenAPI configuration.
:::

## Requirements

- **Node.js:** `>= 24.15.0`
- **TypeScript:** `7.0+` (recommended for full type inference)

## Installation

Install Minahasa in your application. For the TypeScript example below, install the compiler and Node.js types too.

```sh
npm install minahasa@0.0.10
npm install --save-dev typescript @types/node
```

Minahasa supports ESM and CommonJS. The example below uses TypeScript and ESM.
Minahasa installs esbuild for minification. TypeScript applications provide their
own compiler and types. See the [Build Guide](./minahasa-build.md) for production setup.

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

Add the server configuration at the application root.

```ts [minahasa.config.ts]
import type { MinahasaConfig } from 'minahasa';

const config: MinahasaConfig = { port: 3001 };
export default config;
```

Add these settings to the application's `package.json`.

```json [package.json]
{
  "type": "module",
  "scripts": {
    "dev": "minahasa dev",
    "build": "minahasa build",
    "start": "minahasa start",
    "generate:openapi": "minahasa generate openapi"
  }
}
```

Run `npm run dev` in the application. The CLI loads the hosts, starts the listener, and watches for changes. From another terminal:

```sh
curl http://localhost:3001/
curl http://localhost:3001/openapi.json
```

The first request returns `{"success":true,"host":"localhost","message":"Hello world!"}`. Port `3001` comes from the server configuration. The default port is `3000`.

## Build and Start

For the TypeScript application above, add a `tsconfig.json` at the application root.

```json [tsconfig.json]
{
  "compilerOptions": {
    "target": "ES2024",
    "module": "NodeNext",
    "strict": true,
    "types": ["node"]
  },
  "include": ["src/**/*.ts"]
}
```

Stop the development server, then run `npm run build` and `npm start`. See [minahasa build](./minahasa-build.md) for production configuration and deployment.

## Repository Examples

The repository contains TypeScript ESM, JavaScript ESM, and CommonJS applications in `example/`. See [Repository Examples](./examples.md) to run them from a local checkout.

## Next Steps

- Learn how to organize modular endpoints with [Virtual Hosts & Routing](/v0.0.10/guide/virtual-hosts-and-routing).
- Read and send data with [Request & Response](./request-and-response.md), then compose handlers with [Middleware](./middleware.md).
- Add Standard Schema validation and auto-generated docs in [Validation & OpenAPI](/v0.0.10/guide/validation-and-openapi).
- Configure reverse proxies, health checks, and graceful shutdown in [Proxies, Health & Limits](/v0.0.10/guide/production-and-operations).
