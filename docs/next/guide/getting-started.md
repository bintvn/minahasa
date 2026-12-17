---
description: Install Minahasa, define your first virtual host and router, and run the application in development or production.
---

# Getting Started

Minahasa is a lightweight HTTP server and REST API framework built on `node:http`. In this guide, you'll create a TypeScript app, serve a JSON route from a virtual host, and run the app with the Minahasa CLI.

## Requirements

- Node.js `>=24.15.0`
- TypeScript 7 and Node.js types for this TypeScript example

On Windows, use a patched Node.js runtime as described in the [migration verification notes](./migration-from-v0-0-11-to-next.md#migration-verification-coverage).

Minahasa also supports JavaScript in ESM and CommonJS projects. See [JavaScript entry points](./minahasa-dev.md#javascript-entry-points) for their file layout.

## Installation

Run these commands in an empty application directory. The install command uses the released npm package. See the [changelog](./changelog.md) for changes in development and between `0.x` releases.

This is the Next guide. Features such as `defineConfig()`, CLI cluster mode, and separate compiled configuration are not included in v0.0.11. Until the next release is published, use a built local checkout as shown in [Repository Examples](./examples.md) to try them. Use the versioned v0.0.11 guide when installing that release.

```sh
npm init -y
npm install minahasa@0.0.11
npm install --save-dev typescript @types/node
```

Enable ESM and add the CLI scripts to the `package.json` created above. Keep the dependency entries npm added.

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

Create `tsconfig.json` in the application root alongside `package.json`.

```json [tsconfig.json]
{
  "compilerOptions": {
    "target": "ES2024",
    "module": "NodeNext",
    "strict": true,
    "types": ["node"]
  },
  "include": ["src/**/*.ts", "minahasa.config.ts"]
}
```

## Minimal Setup

Create the `src/` directory and define a router for `GET /`.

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

Mount the router on the default virtual host. Set `openapi: true` to publish that host's OpenAPI document at `GET /openapi.json`.

```ts [src/localhost.host.ts]
import { VirtualHost } from 'minahasa';
import localhostRouter from './localhost.router.js';

const localhost = new VirtualHost({
  host: 'localhost',
  default: true,
  openapi: true,
});

localhost.router.add(localhostRouter);
export default localhost;
```

Export the application definition from `src/minahasa.ts`, the TypeScript entry point the CLI looks for. Mark one host as the default when your app defines multiple virtual hosts.

```ts [src/minahasa.ts]
import { defineApp } from 'minahasa';
import localhost from './localhost.host.js';

export default defineApp({
  vhosts: { localhost },
});
```

Add `minahasa.config.ts` in the application root. This example uses port 3001. The framework defaults to port 3000 when `port` is omitted.

```ts [minahasa.config.ts]
import { defineConfig } from 'minahasa';

export default defineConfig({ port: 3001 });
```

## Run in development

Start the server from the application root. The development CLI reloads the app when source files change.

```sh
npm run dev
```

From another terminal, request the route and its OpenAPI document. If port 3001 is already in use, set a free port in `minahasa.config.ts` and use it in both URLs.

```sh
curl http://localhost:3001/
curl http://localhost:3001/openapi.json
```

The first request returns HTTP 200 with this JSON body.

```json
{
  "success": true,
  "host": "localhost",
  "message": "Hello world!"
}
```

The second request returns an OpenAPI 3.2.1 document with `GET /` under `paths`. See [Validation & OpenAPI](./validation-and-openapi.md) to add schemas and operation metadata.

## Build and Start

Stop the development server with Ctrl+C, then build and start the app from the same directory.

```sh
npm run build
npm start
```

The build writes the application and compiled configuration to `.minahasa/`. The CLI creates the server when you run `minahasa start`. The production server uses the port from the build configuration. Request the same two URLs to check the running build. See [minahasa build](./minahasa-build.md) for deployment and listener overrides.

Both commands remain single-process by default. After checking your resource lifecycle, try `npm run dev -- --workers 2` or `npm start -- --workers 2`. Even `--workers 1` enables cluster. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration).

After building, run `npm run generate:openapi` in the application root to write `openapi/default-localhost.json`. This command can run with the server stopped. See the [OpenAPI CLI guide](./openapi-cli.md) for file naming and entry point discovery.

## Repository Examples

The repository contains TypeScript ESM, JavaScript ESM, and CommonJS applications in `example/`. See [Repository Examples](./examples.md) to run them from a local checkout.

## Next Steps

- Organize endpoints and serve static files with [Virtual Hosts & Routing](./virtual-hosts-and-routing.md).
- Read and send data with [Request & Response](./request-and-response.md) and compose handlers with [Middleware](./middleware.md).
- Configure [environment variables](./environment-variables.md) and manage shared resources with [startup and shutdown hooks](./server-lifecycle.md).
- Add [HTTP and WebSocket reverse proxying](./plugins/http-proxy.md) or configure [health checks and HTTP limits](./production-and-operations.md).
