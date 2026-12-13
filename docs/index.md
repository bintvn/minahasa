---
layout: home
---

<div class="minahasa-home">
<section class="minahasa-hero" aria-labelledby="minahasa-title">
<div class="minahasa-intro">
<h1 id="minahasa-title">MinahasaJS</h1>
<p class="minahasa-headline">Build HTTP APIs on Node.js</p>
<p class="minahasa-lead">A lightweight TypeScript framework built on <code>node:http</code>. Route by hostname, validate requests and responses, and generate an OpenAPI document from your routes.</p>
<div class="minahasa-actions">

[Get Started](./guide/getting-started.md) [Validation & OpenAPI](./guide/validation-and-openapi.md)

[CLI](./guide/minahasa-dev.md) · [Virtual Hosts](./guide/virtual-hosts-and-routing.md) · [Repository example](https://github.com/bintvn/minahasa/tree/main/example/minimal)

</div>
<div class="minahasa-install">

```sh
npm --prefix example/minimal run dev
```

</div>
<p class="minahasa-compatibility">Node.js ≥24.15.0 · ESM and CommonJS</p>
</div>

<div class="minahasa-demo" aria-label="Example server">
<div class="minahasa-demo-title">src/minahasa.ts</div>

```ts
import localhost from './localhost.host.js';

export default { localhost };
```

<div class="minahasa-demo-run">

Build the local package and install the example dependencies first. The [Getting Started guide](./guide/getting-started.md) shows the router, host, and entry point files.

```sh
curl http://localhost:3001/
```

The response includes `"message":"Hello world!"`.

</div>
</div>
</section>

<section class="minahasa-section">

## How a request is handled

<ol class="minahasa-flow">
<li>
<strong>Accept the request</strong>
<p>One <code>node:http</code> listener receives traffic for all your hosts.</p>
</li>
<li>
<strong><a href="./guide/virtual-hosts-and-routing#creating-virtual-hosts">Select a virtual host</a></strong>
<p>Minahasa matches the hostname or uses the configured fallback host.</p>
</li>
<li>
<strong><a href="./guide/middleware">Run middleware and handle the route</a></strong>
<p>The host runs its registered pipeline and dispatches to a direct route or a mounted router.</p>
</li>
</ol>
</section>

<section class="minahasa-section">

## Explore the guides

<div class="minahasa-guides">
<article>

### [Organize Routes](./guide/virtual-hosts-and-routing.md)

Serve multiple hostnames on one listener and mount reusable routers at a path prefix.

</article>
<article>

### [Validate & Document APIs](./guide/validation-and-openapi.md)

Infer types from Standard Schema contracts and generate OpenAPI 3.2.1 documents per host.

</article>
<article>

### [Configure Middleware](./guide/middleware.md)

Compose handlers, allow selected CORS origins, and set response headers with `helmet()`.

</article>
<article>

### [Operate a Service](./guide/production-and-operations.md)

Configure trusted proxies, readiness checks, request limits, and graceful shutdown.

</article>
</div>

::: warning Under Active Development
MinahasaJS is in active `0.x` development. Public APIs may change between releases. For now, use it for development and evaluation.
:::

</section>

</div>
