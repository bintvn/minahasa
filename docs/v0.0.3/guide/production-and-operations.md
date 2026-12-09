# Proxies, Health & HTTP Limits

Minahasa provides built-in primitives for running behind reverse proxies, exposing Kubernetes/load-balancer health checks, draining connections cleanly, and bounding HTTP payloads and timeouts.

For constructor options and their defaults, see [Server & Host Options](./configuration.md).

## Trusted Proxies

By default, Minahasa uses the direct socket peer address and the HTTP `Host` header. To accept forwarded client metadata only from specific reverse proxies, supply a `trustProxy(address, hop)` predicate:

```ts
import Minahasa from 'minahasa';

const app = new Minahasa({
  trustProxy(address, hop) {
    return (hop === 0 && address === '10.0.0.5') || (hop === 1 && address === '10.0.1.5');
  },
});
```

### How Proxy Resolution Works

- The immediate socket peer is **hop `0`**.
- Minahasa walks `X-Forwarded-For` from **right to left** while each proxy hop returns `true`, using the first untrusted address (or the leftmost address if the entire chain is trusted) as `request.ip`.
- Configure each upstream proxy to append the address of its incoming peer.
- The trusted socket peer should set `X-Forwarded-Host` and `X-Forwarded-Proto` to the intended values; Minahasa reads their rightmost entries when using a trust function.
- Setting `trustProxy: true` preserves legacy behavior by accepting forwarding headers from any connection.

## Readiness & Graceful Shutdown

Mount `app.readinessHandler` on a virtual host and configure `readinessTimeout` (in milliseconds) to bound dependency health checks:

```ts
const app = new Minahasa({
  readinessTimeout: 500,
  async readinessCheck(signal) {
    const response = await fetch('http://dependency.internal/health', { signal });
    return response.ok;
  },
});

const host = app.vhost.create({ default: true });
host.get('/readyz', app.readinessHandler);
host.get('/livez', (_request, response) => response.end('alive'));
```

- If `readinessTimeout` expires, `readinessHandler` returns HTTP `503` and aborts the `AbortSignal` passed to `readinessCheck(signal)`.
- Omitting `readinessTimeout` waits for `readinessCheck` to resolve without a deadline.

### Connection Draining

During rolling deployments or shutdowns:

1. Call `app.beginDrain()` so `readinessHandler` immediately returns HTTP `503` while the server continues processing in-flight traffic.
2. Once your load balancer stops routing new traffic to the instance, call `await app.close({ timeout: 5000 })` to wait up to 5 seconds for active connections to finish.
3. Inspect the returned result object: `forced: true` indicates that the deadline expired and remaining connections were forcefully closed.

## HTTP Limits & Request Logging

### Body Size & Socket Timeouts

- **`maxBodyBytes`:** Defaults to `1 MiB`. Set it globally in `new Minahasa({ maxBodyBytes })` or override it per route via route options. This limit tracks bytes read by `request.text()`, `request.json()`, and JSON body validation.
- **Node.js Listener Timeouts:** Configure `http.headersTimeout`, `http.requestTimeout`, and `http.keepAliveTimeout` in milliseconds on `new Minahasa()`.

### Request IDs & Completion Hooks

- Every incoming request receives a generated `request.id`, which is also emitted in the `X-Request-Id` response header.
- Set `onRequestEnd` on `new Minahasa()` to observe request metadata upon completion:
  - Request ID, HTTP method, virtual host, route match, duration, status code, and completion reason.
  - `statusCode` is `null` if the client closes the connection before a response is sent, or `408` if a native request timeout occurs after dispatch.
