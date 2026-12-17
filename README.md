# Minahasa.js

A lightweight HTTP server and REST API framework for Node.js, built in TypeScript on top of `node:http`.

[Documentation](https://minahasajs.bintvn.com/) · [npm](https://www.npmjs.com/package/minahasa) · [Changelog](./CHANGELOG.md)

[![npm version](https://img.shields.io/npm/v/minahasa.svg?style=flat-square)](https://www.npmjs.com/package/minahasa)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

Public APIs may change between `0.x` releases.

## What Minahasa provides

- Serve multiple [virtual hosts](./docs/guide/virtual-hosts-and-routing.md) on one listener and compose routes with [middleware](./docs/guide/middleware.md).
- Validate requests and JSON responses with Standard Schema providers such as Zod, infer handler types, and generate [OpenAPI 3.2.1](./docs/guide/validation-and-openapi.md) per virtual host.
- Run and reload apps with the [development CLI](./docs/guide/minahasa-dev.md), then [build and start](./docs/guide/minahasa-build.md) a production launcher.
- Manage resources with [startup and shutdown hooks](./docs/guide/server-lifecycle.md) and let active requests finish during graceful shutdown.
- Serve static files and single-page apps with [`VirtualHost.serveDir()`](./docs/guide/virtual-hosts-and-routing.md#serving-directories-and-spas). Add HTTP and WebSocket reverse proxying with [`@minahasa.js/http-proxy`](./docs/guide/plugins/http-proxy.md).

## Quick start

Minahasa requires Node.js `>=24.15.0` and supports ESM and CommonJS. This example uses TypeScript 7 and ESM.

In an empty application directory, initialize the project and install the dependencies.

```sh
npm init -y
npm install minahasa@0.0.11
npm install --save-dev typescript @types/node
npm pkg set type=module 'scripts.dev=minahasa dev'
```

Add `tsconfig.json` in the application root.

```json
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

Add `minahasa.config.ts` beside it.

```ts
import type { MinahasaConfig } from 'minahasa';

const config: MinahasaConfig = { port: 3000 };
export default config;
```

Create `src/minahasa.ts` with a router, a default virtual host, and the application definition.

```ts
import { defineApp, Router, VirtualHost } from 'minahasa';

const router = new Router();
router.get('/', (_request, response) => {
  response.json({ message: 'Hello world!' });
});

const localhost = new VirtualHost({ host: 'localhost', default: true, openapi: true });
localhost.router.add(router);

export default defineApp({ vhosts: { localhost } });
```

Run `npm run dev`. Open `http://localhost:3000/` for the JSON response and `http://localhost:3000/openapi.json` for the generated OpenAPI document. If port 3000 is already in use, set a free port in `minahasa.config.ts` and use it in both URLs.

The [Getting Started guide](./docs/guide/getting-started.md) walks through a modular app and the build and start commands. The [repository examples](./docs/guide/examples.md) include TypeScript, JavaScript ESM, CommonJS, and standalone setups.

## Learn more

- [Configuration](./docs/guide/configuration.md) and [environment variables](./docs/guide/environment-variables.md)
- [Request and response helpers](./docs/guide/request-and-response.md) and [file uploads](./docs/guide/file-uploads-and-responses.md)
- [Export OpenAPI JSON with the CLI](./docs/guide/openapi-cli.md) and [connect a viewer](./docs/guide/validation-and-openapi.md#api-reference-viewer-integration)
- [Trusted proxies, readiness, and HTTP limits](./docs/guide/production-and-operations.md)

## Contributing

Use [GitHub Issues](https://github.com/bintvn/minahasa/issues) to report bugs or discuss API changes, or join the [Minahasa Discord](https://discord.gg/7PNmMxykSF).

From the repository root, run `npm ci`, `npm run typecheck`, and `npm run prepublishOnly`. The [Contributing & Releases guide](./docs/guide/contributing-and-releases.md) covers the docs build, package verification, and manual npm release workflow.

## License

MIT © [Bintan](https://bintvn.com)
