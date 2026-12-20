---
layout: home
---

<div class="minahasa-home">
<section class="minahasa-hero" aria-labelledby="minahasa-title">
<div class="minahasa-intro">
<h1 id="minahasa-title">MinahasaJS</h1>
<p class="minahasa-headline">Build HTTP APIs on Node.js</p>
<p class="minahasa-lead">A lightweight TypeScript framework built on <code>node:http</code>. Validate requests and responses, generate OpenAPI from your routes, and add the virtual-host plugin to serve multiple hostnames.</p>
<div class="minahasa-actions">

[Get Started](./guide/getting-started.md) [Validation & OpenAPI](./guide/validation-and-openapi.md)

[CLI](./guide/minahasa-dev.md) · [Virtual Hosts](./guide/virtual-hosts-and-routing.md) · [Repository example](https://github.com/bintvn/minahasa/tree/main/example/minimal)

</div>
<div class="minahasa-install">

```sh
npm create minahasa@latest
```

</div>
<p class="minahasa-compatibility">Node.js ≥24.15.0 · ESM and CommonJS</p>
</div>

<div class="minahasa-demo" aria-label="Example server">
<div class="minahasa-demo-title">src/app.ts</div>

```ts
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

<div class="minahasa-demo-run">

Choose a project name and template, then accept the default to install dependencies and start the development server. The TypeScript template includes the route above and sets `APP_NAME` to your project name. See [Getting Started](./guide/getting-started.md) for the manual steps and other templates.

```sh
curl http://localhost:3000/
```

The response includes `success`, the project `name`, and `"message":"Hello world!"`.

</div>
</div>
</section>

<section class="minahasa-section">

## How a request is handled

<ol class="minahasa-flow">
<li>
<strong>Accept the request</strong>
<p>One <code>node:http</code> listener receives traffic for the application.</p>
</li>
<li>
<strong><a href="./guide/virtual-hosts-and-routing#creating-virtual-hosts">Route by hostname when configured</a></strong>
<p>With the virtual-host plugin, Minahasa matches the hostname or uses the configured fallback host.</p>
</li>
<li>
<strong><a href="./guide/middleware">Run middleware and handle the route</a></strong>
<p>The application runs its registered pipeline and dispatches to a direct route or a mounted router.</p>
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
