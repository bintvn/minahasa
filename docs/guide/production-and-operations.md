# Proxies, Health & HTTP Limits

Minahasa provides built-in primitives for running behind reverse proxies, exposing Kubernetes/load-balancer health checks, draining connections cleanly, and bounding HTTP payloads and timeouts.

For constructor options and their defaults, see [Server & Host Options](./configuration.md).

## Trusted Proxies

The underlying server defaults to `trustProxy: false`, using the direct socket peer and HTTP `Host` header. The development CLI currently sets `trustProxy: true`; it does not expose a proxy predicate option. Restrict access to the development listener and do not use it as a production server.

The server API also supports a `trustProxy(address, hop)` predicate for deployments that configure the server separately. The CLI does not expose its server instance to the application entry point.

### How Proxy Resolution Works

- The immediate socket peer is **hop `0`**.
- Minahasa walks `X-Forwarded-For` from **right to left** while each proxy hop returns `true`, using the first untrusted address (or the leftmost address if the entire chain is trusted) as `request.ip`.
- Configure each upstream proxy to append the address of its incoming peer.
- The trusted socket peer should set `X-Forwarded-Host` and `X-Forwarded-Proto` to the intended values; Minahasa reads their rightmost entries when using a trust function.
- Setting `trustProxy: true` preserves legacy behavior by accepting forwarding headers from any connection.

## Readiness & Graceful Shutdown

The underlying server exposes a readiness handler that returns JSON `{ "ready": true }` with status 200 or `{ "ready": false }` with status 503. A configured dependency check can use an `AbortSignal`; a configured timeout aborts it and returns 503. Without a timeout, the check has no deadline.

The CLI does not expose readiness configuration or automatically register `/readyz`, `/livez`, or `/health`. Applications must explicitly register their own routes. `readinessTimeout` is a server option in the range 1–2147483647 ms, not a virtual host option.

### Connection Draining

The underlying server can enter drain mode, making its readiness handler return 503 while existing requests continue. Its `close({ timeout })` waits for active connections and reports whether connections were forced closed. Valid close timeouts range from 0 to 2147483647 ms; `close()` without a timeout waits without that deadline. These operations are not exposed through the CLI host entry point.

## HTTP Limits & Request Logging

### Body Size & Socket Timeouts

- **`maxBodyBytes`:** Defaults to `1 MiB`. Override it per route via route options. The limit applies to JSON, text, forms, and uploads. The underlying server also accepts a global nonnegative safe integer limit; the CLI does not expose it.
- **Node.js Listener Timeouts:** The underlying server accepts `http.headersTimeout`, `http.requestTimeout`, and `http.keepAliveTimeout` in milliseconds; the CLI does not expose these options.

### Request IDs & Completion Hooks

- Every incoming request receives a generated `request.id`, which is also emitted in the `X-Request-Id` response header.
- The underlying server accepts an `onRequestEnd` hook to observe request metadata; the CLI does not expose this hook:
  - Request ID, HTTP method, virtual host, route match, duration, status code, and completion reason.
  - `statusCode` is `null` if the client closes the connection before a response is sent, or `408` if a native request timeout occurs after dispatch.

For example, a completed route may produce this `RequestEndEvent`:

```json
{
  "requestId": "example-id",
  "method": "GET",
  "route": "/users/:id",
  "virtualHost": "localhost",
  "durationMs": 2.5,
  "statusCode": 200,
  "match": "route",
  "reason": "finished"
}
```

`match` can be `route`, `middleware`, `unmatched`, `router-disabled`, or `virtual-host-stopped`. `reason` is `finished` or `aborted`. Hook failures are isolated from request handling.
