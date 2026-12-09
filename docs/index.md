---
layout: home

hero:
  name: "MinahasaJS"
  text: "Lightweight HTTP & REST Framework for Node.js"
  tagline: "Built in TypeScript 7.0+ directly on node:http with virtual hosts, Standard Schema validation, and OpenAPI 3.1 generation."
  actions:
    - theme: brand
      text: Get Started
      link: /guide/getting-started
    - theme: alt
      text: Validation & OpenAPI
      link: /guide/validation-and-openapi
    - theme: alt
      text: View on GitHub
      link: https://github.com/bintvn/minahasa

features:
  - title: Native HTTP Core
    details: Built directly on top of node:http with built-in virtual hosts, modular routing, middleware pipelines, and a Commander-powered CLI.
  - title: Type-Safe Schemas & OpenAPI 3.1
    details: Compatible with Standard Schema v1 (such as Zod) to infer validated request and JSON response types while generating OpenAPI 3.1.2 documents automatically.
  - title: Multi-Tenant Virtual Hosts
    details: Isolate routes, middleware, OpenAPI specs, and custom error handlers per hostname or fallback host on a single listener.
  - title: Dual ESM & CommonJS
    details: First-class support for both ESM and CommonJS consumers targeting Node.js >= 24.15.0.
---

::: warning Under Active Development
**MinahasaJS** is currently in `0.x` active development. Public APIs are evolving and are not yet recommended for production workloads.
:::

## Quick Peek

```ts
import Minahasa from 'minahasa';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
});

const defaultVhost = server.vhost.create({ default: true });

defaultVhost.get('/', (_request, response) => {
  response.json({ success: true, message: 'Welcome to MinahasaJS!' });
});

await server.listen();
```
