# Getting Started

This page describes minahasa v0.0.2. This archive preserves the API of this release.

::: warning Development Status
This historical 0.x release is an early preview. Public APIs change between releases.
::: Version 0.0.2 fixes package version reading.

## Requirements

This package requires Node.js `>= 24.15.0`.

## Installation

::: code-group

```sh [npm]
npm install minahasa@0.0.2
```

```sh [pnpm]
pnpm add minahasa@0.0.2
```

```sh [yarn]
yarn add minahasa@0.0.2
```

:::

### Module Formats

The package provides ESM and CommonJS entry points.

## Minimal Setup

```ts
import Minahasa from 'minahasa';

const app = new Minahasa({ host: 'localhost', port: 3000 });
app.get('/', (_request, response) => response.json({ ok: true }));
await app.listen();
```

Run the application in Node.js and request `http://localhost:3000/`. Use `await app.close()` to close the listener.

## Next Steps

See [Virtual Hosts & Routing](./virtual-hosts-and-routing.md), [Validation & OpenAPI](./validation-and-openapi.md), and [Proxies, Health & Limits](./production-and-operations.md) for this version.
