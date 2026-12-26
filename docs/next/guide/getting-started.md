---
description: Create a Minahasa application and run it in development or production.
---

# Getting Started

Minahasa is a lightweight HTTP server and REST API framework built on `node:http`. Create a project with the initializer to serve your first JSON route with the Minahasa CLI.

## Requirements

- Node.js `>=24.15.0` and npm

On Windows, use a patched Node.js runtime as described in the [migration verification notes](./cluster-performance.md#integration-coverage).

## Create a project

Run the initializer in the directory where you want to create the project:

```sh
npm create minahasa@latest
```

Answer the prompts in order:

1. **Project name**: enter a name such as `my-minahasa-app`. Use 1–214 lowercase letters, digits, hyphens, or underscores. Start with a letter or digit. The names `node_modules`, `favicon`, `con`, `prn`, `aux`, `nul`, `com0`–`com9`, and `lpt0`–`lpt9` are reserved. The destination must not already exist.
2. **Choose a template**: select TypeScript, JavaScript (CommonJS), or JavaScript (ESM). The TypeScript template uses ESM and includes TypeScript and Node.js types.
3. **Install dependencies and start the development server?**: Yes is the default. It runs `npm install` and then `npm run dev` in the new project. Choose No to create the project and display the manual steps instead:

```sh
cd my-minahasa-app
npm install
npm run dev
```

Replace `my-minahasa-app` with your chosen name. The generated `.env` sets `APP_NAME` to that name. The currently released initializer may install the CLI locally. The upcoming initializer supports global CLI setup. See [Global CLI setup and migration](./global-cli.md) for both options. The core package can also be used without the CLI; see the [CLI migration guide](./migration-from-v0-0-13-to-v0-0-14.md).

## Minimal Setup

The templates create a single application with a `GET /` route registered directly on `app`. The TypeScript project has this layout:

```text
my-minahasa-app/
├── .env
├── package.json
├── package-lock.json
├── minahasa.config.ts
├── tsconfig.json
└── src/
    ├── app.ts
    └── minahasa.ts
```

JavaScript projects omit `tsconfig.json` and use `minahasa.config.js`, `app/app.js`, and `app/minahasa.js`. CommonJS uses `require` and `module.exports`, while ESM uses `import` and `export`. The entry point exports the application through `defineApp()` for the CLI. The TypeScript route is:

```ts [src/app.ts]
import minahasa from 'minahasa';

const app = minahasa();

app.get('/', (_request, response) => {
  response.status(200).json({
    success: true,
    name: process.env['APP_NAME'],
    message: 'Hello world!',
  });
});

export default app;
```

The generated configuration uses port `3000`. OpenAPI is not enabled in the templates; see [Validation & OpenAPI](./validation-and-openapi.md) to enable and configure it.

## Run in development

If you selected Yes, the development server is already running. Otherwise, run `npm run dev` from the project directory after installing dependencies. The CLI reloads the application when source files change.

From another terminal, request the route:

```sh
curl http://localhost:3000/
```

For a project named `my-minahasa-app`, the response is HTTP 200:

```json
{
  "success": true,
  "name": "my-minahasa-app",
  "message": "Hello world!"
}
```

If port 3000 is in use, change the port in `minahasa.config.ts` or `minahasa.config.js` and use that port in the request.

## Build and Start

Stop the development server with Ctrl+C, then run these commands from the project directory:

```sh
npm run build
npm start
```

The build writes the application and compiled configuration to `.minahasa/`. The CLI starts the production server using the configured port. Request `http://localhost:3000/` again to verify the build, then stop the server with Ctrl+C. See [minahasa build](./minahasa-build.md) for deployment and listener overrides.

Both commands remain single-process by default. After checking your resource lifecycle, try `npm run dev -- --workers 2` or `npm start -- --workers 2`. Even `--workers 1` enables cluster. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration).

The templates also include `npm run generate:openapi`. Enable OpenAPI before generating a document; see the [OpenAPI CLI guide](./openapi-cli.md).

## Repository Examples

The repository contains TypeScript ESM, JavaScript ESM, and CommonJS applications in `example/`. See [Repository Examples](./examples.md) to run them from a local checkout.

## Next Steps

- Organize endpoints and serve static files with [Virtual Hosts & Routing](./virtual-hosts-and-routing.md).
- Read and send data with [Request & Response](./request-and-response.md) and compose handlers with [Middleware](./middleware.md).
- Configure [environment variables](./environment-variables.md) and manage shared resources with [startup and shutdown hooks](./server-lifecycle.md).
- Add [HTTP and WebSocket reverse proxying](./plugins/http-proxy.md) or configure [health checks and HTTP limits](./production-and-operations.md).
