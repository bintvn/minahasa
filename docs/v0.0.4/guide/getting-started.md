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
npm install minahasa@0.0.4
```

```bash [pnpm]
pnpm add minahasa@0.0.4
```

```bash [yarn]
yarn add minahasa@0.0.4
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

This self-contained example uses the historical server API:

```ts
import Minahasa from 'minahasa';

const server = new Minahasa({ host: 'localhost', port: 3000 });
const host = server.vhost.create({ default: true });
host.get('/', (_request, response) => response.json({ ok: true }));
await server.listen();
```

## Repository Examples

Repository examples change over time. The setup above describes this archived package; current repository examples target a newer API.

## Next Steps

- Learn how to organize modular endpoints with [Virtual Hosts & Routing](./virtual-hosts-and-routing).
- Read and send data with [Request & Response](./request-and-response.md), then compose handlers with [Middleware](./middleware.md).
- Add Standard Schema validation and auto-generated docs in [Validation & OpenAPI](./validation-and-openapi).
- Configure reverse proxies, health checks, and graceful shutdown in [Proxies, Health & Limits](./production-and-operations).
