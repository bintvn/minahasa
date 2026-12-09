# Middleware

Register middleware on a virtual host with `host.use()` or on a mounted `Router` with `router.use()`. Add an optional path prefix to limit which requests reach the middleware. Both virtual hosts and routers also accept a list of handlers when you register an endpoint.

## Handler order

Layers run in registration order. Register a host-wide middleware before the routes or routers that need it. When a handler finishes with the response still open, calling `next()` lets the pipeline continue. Sending a response ends the pipeline for that request.

```ts
host.use('/api', (request, response, next) => {
  response.setHeader('X-Api-Version', '1');
  next();
});
```

Throw an error or call `next(error)` to reach the virtual host's [error handler](./virtual-hosts-and-routing.md#custom-error-not-found-handlers). For asynchronous work, await it in the handler before calling `next()`.

## CORS and security headers

Minahasa exports `cors()` and `helmet()` as request handlers. This example allows browser requests from one frontend origin and sets security headers on the default host.

```ts
import Minahasa, { cors, helmet } from 'minahasa';

const app = new Minahasa({ host: '127.0.0.1', port: 3000 });
const host = app.vhost.create({ default: true });

host.use(helmet());
host.use(
  cors({
    origin: ['https://app.example.test'],
    methods: ['GET'],
  }),
);

host.get('/api/status', (_request, response) => {
  response.json({ ok: true });
});

await app.listen();
```

Check the preflight for the allowed origin.

```sh
curl -i -X OPTIONS http://127.0.0.1:3000/api/status \
  -H 'Origin: https://app.example.test' \
  -H 'Access-Control-Request-Method: GET'
```

The middleware returns `204` by default with the matching `Access-Control-Allow-Origin` header. An ordinary `OPTIONS` request continues through the pipeline. Set `preflightContinue: true` when a downstream handler should finish preflights. Use explicit origins if you enable `credentials`.

`helmet()` sets headers including Content Security Policy, Referrer Policy, and `X-Content-Type-Options`. Configure its options for the resources your app serves. For example, a host that serves an OpenAPI viewer may need CSP directives for the viewer's scripts and styles.
