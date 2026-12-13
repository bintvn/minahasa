# Getting Started

This page describes minahasa v0.0.0. This archive preserves the API of this release.

::: warning Development Status
This historical 0.x release is an early preview. Public APIs change between releases.
:::

## Requirements

This package requires Node.js `>= 24.15.0`.

## Installation

::: code-group

```sh [npm]
npm install minahasa@0.0.0
```

```sh [pnpm]
pnpm add minahasa@0.0.0
```

```sh [yarn]
yarn add minahasa@0.0.0
```

:::

### Module Formats

The package provides ESM and CommonJS entry points.

## Minimal Setup

```ts
import Minahasa from 'minahasa';

const app = new Minahasa({ host: 'localhost', port: 3000 });
await app.initialize();
console.log(app.initialized);
```

In v0.0.0, `initialize()` prints the banner; it does not set `initialized` to `true`. This release does not expose an HTTP listener or routing API.

## Next Steps

See [Virtual Hosts & Routing](./virtual-hosts-and-routing.md), [Validation & OpenAPI](./validation-and-openapi.md), and [Proxies, Health & Limits](./production-and-operations.md) for this version.
