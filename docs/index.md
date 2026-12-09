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

</div>
<div class="minahasa-install">

```sh
npm install minahasa
```

</div>
<p class="minahasa-compatibility">Node.js ≥24.15.0 · ESM and CommonJS</p>
</div>

<div class="minahasa-demo" aria-label="Example server">
<div class="minahasa-demo-title">server.ts</div>

```ts
import Minahasa from 'minahasa';

const app = new Minahasa({ host: '127.0.0.1', port: 3000 });
const host = app.vhost.create({ default: true });

host.get('/', (_request, response) => {
  response.json({ ok: true });
});

await app.listen();
```

<div class="minahasa-demo-run">

Run `node server.ts` in an ESM project. From another terminal, send a request.

```sh
curl http://127.0.0.1:3000/
```

The server responds with `{"ok":true}`.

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

Infer types from Standard Schema contracts and generate OpenAPI 3.1.2 documents per host.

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
</section>

<section class="minahasa-section">

## What’s new in v0.0.3

- Create the [default host](./guide/virtual-hosts-and-routing.md#creating-virtual-hosts) explicitly and configure [OpenAPI per host](./guide/validation-and-openapi.md#route-validation-host-openapi-setup).
- [Generate OpenAPI JSON from the CLI](./guide/openapi-cli.md) using your compiled application module.
- [Configure readiness, request limits, and shutdown](./guide/production-and-operations.md) and observe request completion with `onRequestEnd`.

See the [changelog](./guide/changelog.md) for the full release history.

::: warning Under Active Development
MinahasaJS is in active `0.x` development. Public APIs may change between releases. For now, use it for development and evaluation.
:::

</section>
</div>
