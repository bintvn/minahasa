---
description: Register middleware on virtual hosts and routers, control handler order, and configure CORS and security headers.
---

# Middleware

Register middleware on a virtual host with `host.use()` or on a mounted `Router` with `router.use()`. Add an optional path prefix to limit which requests reach the middleware. Both virtual hosts and routers also accept a list of handlers when you register an endpoint.

The named `Application` export also supports `use()` and route middleware. `VirtualHost` extends `Application`, so the same registration and handler ordering apply to both.

Use the [`@minahasa.js/http-proxy` middleware](./plugins/http-proxy.md) to send matching requests to an upstream service.

## Handler order

Layers run in registration order. Register a host-wide middleware before the routes or routers that need it. When a handler finishes with the response still open, calling `next()` lets the pipeline continue. Sending a response ends the pipeline for that request.

```ts
host.use('/api', (request, response, next) => {
  response.setHeader('X-Api-Version', '1');
  next();
});
```

Throw an error or call `next(error)` to reach the virtual host's [error handler](./virtual-hosts-and-routing.md#custom-error-not-found-handlers). For asynchronous work, await it in the handler before calling `next()`.

## Request metadata for middleware

`getMatchedPrefix(request)` returns the encoded prefix of the current middleware match, including parent router mounts. `getRequestOrigin(request)` returns the origin resolved by Minahasa, and `getDefaultBodyLimit(request)` returns the application's default request body limit. Import these helpers from `minahasa`.

For middleware that handles WebSockets, `getWebSocketHead(request)` returns the bytes already read after a dispatched upgrade. The buffer may be empty. It returns `undefined` for ordinary HTTP requests.

## CORS and security headers

Minahasa exports `cors()` and `helmet()` as request handlers. Install the dependencies in [Virtual Host Management](./virtual-host-management.md) for the default host below. This example allows browser requests from one frontend origin and sets security headers on the default host.

```ts
import { Router, cors, helmet } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';

const host = new VirtualHost({ default: true });
const router = new Router();

host.use(helmet());
host.use(
  cors({
    origin: ['https://app.example.test'],
    methods: ['GET'],
  }),
);

router.get('/api/status', (_request, response) => {
  response.json({ ok: true });
});

host.router.add(router);
export default { host };
```

Check the preflight for the allowed origin.

```sh
curl -i -X OPTIONS http://127.0.0.1:3000/api/status \
  -H 'Origin: https://app.example.test' \
  -H 'Access-Control-Request-Method: GET'
```

The middleware returns `204` by default with the matching `Access-Control-Allow-Origin` header. An ordinary `OPTIONS` request continues through the pipeline. Set `preflightContinue: true` when a downstream handler should finish preflights. Use explicit origins if you enable `credentials`.

`helmet()` sets headers including Content Security Policy, Referrer Policy, and `X-Content-Type-Options`. Configure its options for the resources your app serves. For example, a host that serves an OpenAPI viewer may need CSP directives for the viewer's scripts and styles.

## Route middleware

A route options object accepts `middleware: [handler]`. Its middleware runs before schema validation and the contracted handler. `host.use()` and `router.use()` accept a handler list and an optional path prefix. Call `next()` to continue, `next(error)` to forward an error, or end the response to stop the pipeline.

## CORS options

| Option                 | Default                               | Behavior                                                                                                       |
| ---------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `origin`               | `'*'`                                 | Boolean, string, regular expression, array, or synchronous/asynchronous callback receiving origin and request. |
| `methods`              | `GET, HEAD, PUT, PATCH, POST, DELETE` | Allowed methods for preflight.                                                                                 |
| `allowedHeaders`       | Reflected request headers             | Explicit allowed headers for preflight.                                                                        |
| `exposedHeaders`       | Unset                                 | Headers exposed to browser code.                                                                               |
| `credentials`          | `false`                               | Enables the credentials header; configure origins carefully.                                                   |
| `maxAge`               | Unset                                 | Preflight cache duration in seconds.                                                                           |
| `preflightContinue`    | `false`                               | Pass preflight to later handlers instead of ending it.                                                         |
| `optionsSuccessStatus` | `204`                                 | Status used for completed preflight.                                                                           |

## Helmet options

| Option                                                             | Default                                                                                      |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `contentSecurityPolicy`                                            | Enabled with default directives; `directives`, `useDefaults`, and `reportOnly` customize it. |
| `crossOriginEmbedderPolicy`                                        | Disabled; enabling defaults to `require-corp`.                                               |
| `crossOriginOpenerPolicy`, `crossOriginResourcePolicy`             | Enabled, `same-origin`.                                                                      |
| `originAgentCluster`                                               | Enabled.                                                                                     |
| `referrerPolicy`                                                   | Enabled, `no-referrer`.                                                                      |
| `strictTransportSecurity`                                          | Enabled, 31536000 seconds, includes subdomains, no preload.                                  |
| `xContentTypeOptions`, `xDnsPrefetchControl`, `xDownloadOptions`   | Enabled: `nosniff`, `off`, `noopen`.                                                         |
| `xFrameOptions`, `xPermittedCrossDomainPolicies`, `xXssProtection` | Enabled: `SAMEORIGIN`, `none`, `0`.                                                          |
| `xPoweredBy`                                                       | Header is left unchanged; set `false` to remove it.                                          |
