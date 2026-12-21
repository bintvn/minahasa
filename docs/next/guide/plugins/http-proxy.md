---
description: Configure HTTP, HTTPS, and WebSocket reverse proxies by host or path with request filters and URL rewrites.
---

# Minahasa.js HTTP Proxy Plugin

Install the proxy with core and the virtual-host plugin for the example below. In a single application, mount the same middleware with `app.use(path, proxy(target, options))` and omit the host plugin. For earlier proxy upgrades, see [Migration from v0.0.9 to v0.0.10](/v0.0.11/guide/migration-from-v0-0-9-to-v0-0-10.md).

Run the following command once these versions are available on npm. See [Repository Examples](../examples.md#installation-from-package-archives) for local verification.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14 "@minahasa.js/virtual-host@0.0.1" "@minahasa.js/http-proxy@0.0.2"
```

Set `target` to an absolute origin such as `http://127.0.0.1:4100` or `https://api.example.com`. Configure the origin in your application and use `rewritePath` to change the upstream pathname.

## Proxy a virtual host or path

Use `/` to proxy the whole virtual host. Register local endpoints before it so they have a chance to respond first.

```ts [src/minahasa.ts]
import { proxy } from '@minahasa.js/http-proxy';
import { defineApp } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';

const web = new VirtualHost({ host: 'web.example.test', default: true });
web.get('/health', (_request, response) => response.send('OK'));
web.use('/', proxy('http://127.0.0.1:4100'));

const api = new VirtualHost({ host: 'api.example.test' });
api.use('/billing', proxy('https://billing.example.com', { stripPrefix: true }));

export default defineApp({ vhosts: { web, api } });
```

The `/billing` mount matches `/billing` and `/billing/invoices`. A request for `/billing/invoices?paid=true` goes to `/invoices?paid=true` with `stripPrefix: true`. Omit that option to send `/billing/invoices?paid=true`.

## Compose with a router or middleware

Extend the entry above and merge its imports. The sample token check below only illustrates middleware order; replace it with your application's authorization.

```ts
import { proxy } from '@minahasa.js/http-proxy';
import { Router, type RequestHandler } from 'minahasa';

const requireAdmin: RequestHandler = (request, response, next) => {
  if (request.headers.authorization !== 'Bearer example-token') {
    response.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
};

const services = new Router();
services.use('/reports', proxy('http://127.0.0.1:4200', { stripPrefix: true }));
api.router.add(services, '/services');

api.use('/admin', requireAdmin, proxy('http://127.0.0.1:4300'));
```

The reports proxy strips both `/services` and `/reports`, so `/services/reports/daily` reaches `/daily`. A request for exactly the matched prefix becomes `/`. The original query string is preserved, including duplicate values and percent encoding.

Place authentication, rate limits, and header middleware before the proxy. Keep middleware that consumes the body, such as calls to `request.json()` or `request.formData()`, off the proxied request path so the upstream can receive the original bytes.

## Filter and rewrite requests

This alternative creates another named host. Add `legacy` to the entry's exported `vhosts` to serve it alongside the default host.

```ts
import { proxy } from '@minahasa.js/http-proxy';
import { VirtualHost } from '@minahasa.js/virtual-host';

const legacy = new VirtualHost({ host: 'legacy.example.test', openapi: true });

legacy.use(
  '/',
  proxy('http://127.0.0.1:4400', {
    filter: (request) => request.path !== '/openapi.json',
    rewritePath: (pathname) => '/v2' + pathname,
    timeoutMs: 15_000,
    maxBodyBytes: 8 * 1024 * 1024,
  }),
);
```

| Option                           | Behavior                                                                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `ws`                             | Proxy WebSocket upgrades on this mount. Defaults to `false`.                                                                                  |
| `filter(request)`                | Return `false` to continue to the next Minahasa handler. The callback can be async.                                                           |
| `stripPrefix`                    | Remove the matched prefix, including the router mount. Defaults to `false`.                                                                   |
| `rewritePath(pathname, request)` | Return an encoded pathname starting with `/`. Runs after prefix stripping and preserves the original query string. The callback can be async. |
| `timeoutMs`                      | Deadline to receive upstream response headers and idle timeout for the upstream connection. Defaults to `30000` ms.                           |
| `maxBodyBytes`                   | Byte limit for the streamed request body. Defaults to the application's limit of 1 MiB unless configured. Set it higher for upload mounts.    |

Minahasa processes proxy middleware in registration order, before the built-in OpenAPI endpoint and static directories. Use `filter` to reserve those paths when mounting a proxy at `/`. Proxy mounts use prefix matching and appear as middleware in request observations.

## Limit upstream connections

Replace the earlier proxy registrations with the mounts below to share a Node.js agent across two HTTP upstreams. Replace the original `export default` with the cleanup-aware export below. Use an `https.Agent` for HTTPS targets. Do not append another `/` proxy after an existing catch-all proxy, because the earlier one already handles those requests.

```ts
import { Agent } from 'node:http';

const agent = new Agent({
  keepAlive: true,
  maxSockets: 20,
  maxTotalSockets: 100,
  maxFreeSockets: 5,
});
web.use('/', proxy('http://127.0.0.1:4100', { agent }));
api.use('/', proxy('http://127.0.0.1:4200', { agent }));

export default defineApp({
  vhosts: { web, api },
  onShutdown() {
    agent.destroy();
  },
});
```

`maxSockets` applies per upstream origin and `maxTotalSockets` applies across origins using the same agent. Requests wait for an available socket and the proxy's `timeoutMs` includes that wait. Destroy an application-owned agent after shutting down its proxy mounts. Established WebSocket connections are detached from the HTTP agent pool after upgrade.

An upload starts streaming into the proxy after the agent assigns an upstream socket. While the request waits, backpressure limits how much of the upload the proxy reads from the client.

## WebSocket upgrades

To forward a Vite server, replace the earlier `web.use('/', ...)` mount with this one. Keep any local routes before it.

```ts
web.use('/', proxy('http://localhost:5173', { ws: true }));
```

The public hostname and path handle both HTTP requests and WebSocket upgrades. A Vite development server behind this mount can use the usual same-origin HMR connection. Upgrades go through the same vhost and route selection, earlier middleware, filters, and path rewrites as HTTP requests. The proxy forwards the WebSocket subprotocol and upstream handshake response.

The upstream timeout applies during the handshake. Established WebSockets can stay open until either peer closes them or Minahasa reloads or shuts down. Gate access to the mount with the same authentication and origin checks your application uses for its WebSockets.

For proxied HTML, choose the Content Security Policy for that frontend. To let the upstream supply CSP, configure `helmet({ contentSecurityPolicy: false })` for the proxy paths and use `helmet()` for your local paths.

## Upstream responses and failures

- The proxy forwards final upstream status codes and response headers such as `Location` and multiple `Set-Cookie` values. Configure the upstream service's public URL and cookie paths if mounting it under a different prefix.
- The proxy sets `Host` to the configured upstream and rebuilds `X-Forwarded-For`, `X-Forwarded-Host`, and `X-Forwarded-Proto` from Minahasa's resolved request metadata. See [Trusted Proxies](../production-and-operations.md#trusted-proxies) if Minahasa itself runs behind a proxy.
- Minahasa sends `413` for a body over the configured limit, `502` for an upstream connection failure, and `504` for an upstream timeout when it can still send a status. If a stream fails after the response starts, Minahasa closes the connection. Closing the client connection also cancels the upstream request.
- HTTPS upstreams use Node.js certificate verification for both HTTP requests and WebSocket handshakes.
