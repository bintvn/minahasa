# Minahasa.js

A lightweight HTTP server and REST API framework for Node.js, built in TypeScript on top of `node:http`.

[Documentation](https://minahasajs.bintvn.com/) · [npm](https://www.npmjs.com/package/minahasa) · [Changelog](./CHANGELOG.md)

[![npm version](https://img.shields.io/npm/v/minahasa.svg?style=flat-square)](https://www.npmjs.com/package/minahasa)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)

Public APIs may change between `0.x` releases.

The repository examples use the global CLI. The initializer available on npm may use a different setup until its global CLI update is released.

## What Minahasa provides

- Serve a single application or multiple [virtual hosts](./docs/guide/virtual-hosts-and-routing.md) on one listener and compose routes with [middleware](./docs/guide/middleware.md).
- Validate requests and JSON responses with Standard Schema providers such as Zod, infer handler types, and generate [OpenAPI 3.2.1](./docs/guide/validation-and-openapi.md) per virtual host.
- Run and reload apps with the [development CLI](./docs/guide/minahasa-dev.md), then [build and start](./docs/guide/minahasa-build.md) a production server.
- Manage resources with [startup and shutdown hooks](./docs/guide/server-lifecycle.md) and let active requests finish during graceful shutdown.
- Serve static files and single-page apps with [`app.serveDir()`](./docs/guide/virtual-hosts-and-routing.md#serving-directories-and-spas). Add HTTP and WebSocket reverse proxying with [`@minahasa.js/http-proxy`](./docs/guide/plugins/http-proxy.md).

## Quick start

Minahasa requires Node.js `>=24.15.0` and npm. Create a project in your chosen parent directory:

```sh
npm create minahasa@latest
```

Enter a project name, choose **TypeScript**, **JavaScript (CommonJS)**, or **JavaScript (ESM)**, then answer **Install dependencies and start the development server?** The default, Yes, runs `npm install` and `npm run dev` for you. If you choose No, follow the displayed manual steps:

```sh
cd my-minahasa-app
npm install
npm run dev
```

Replace `my-minahasa-app` with your project name. The template sets `APP_NAME` in `.env` to that name and registers `GET /` directly on a single application. With the server running, request it from another terminal:

```sh
curl http://localhost:3000/
```

For a project named `my-minahasa-app`, the response is:

```json
{ "success": true, "name": "my-minahasa-app", "message": "Hello world!" }
```

Stop the development server with Ctrl+C. From the project directory, build and start the production server:

```sh
npm run build
npm start
```

Request the same URL to verify the production server. If port 3000 is in use, change it in the generated configuration. OpenAPI is not enabled by default; see [Validation & OpenAPI](./docs/guide/validation-and-openapi.md) to configure it. Core can also run standalone without the CLI.

## CLI installation and compatibility

Install the CLI globally for the repository examples and compatible projects:

```sh
npm install --global @minahasa.js/cli@0.0.2
minahasa info
```

CLI `0.0.2` supports core CLI API 1. The CLI resolves core from the current project. A local CLI installation is also supported. npm scripts prefer the local executable, while terminal commands follow PATH. TypeScript projects need their own compiler or one provided by their workspace. If production runs `minahasa start` after `npm ci --omit=dev`, make a compatible CLI available globally or install it as a production dependency.

Plugins have their own core peer dependency requirements. Check that the plugin versions you install support your core version, including `0.0.15`.
For multiple domains, follow the [Virtual Host Management guide](./docs/guide/virtual-host-management.md) to install the plugin and register hosts. The [Getting Started guide](./docs/guide/getting-started.md) covers the build and start commands. See the [repository examples](./docs/guide/examples.md) for TypeScript, JavaScript ESM, CommonJS, and standalone setups. If you are upgrading, read the [v0.0.13 to v0.0.14 migration guide](https://minahasajs.bintvn.com/guide/migration-from-v0-0-13-to-v0-0-14).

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
