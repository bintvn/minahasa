---
description: Configure trusted proxies, readiness checks, graceful connection draining, HTTP limits, and request logging.
---

# Proxies, Health & HTTP Limits

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

Minahasa provides built-in primitives for running behind reverse proxies, exposing Kubernetes/load-balancer health checks, draining connections cleanly, and bounding HTTP payloads and timeouts.

For constructor options and their defaults, see [Server & Host Options](./configuration.md).

## Trusted Proxies

The server and CLI default to `trustProxy: false`, using the direct socket peer and HTTP `Host` header. Set `trustProxy` in the server configuration if the listener runs behind a proxy.

Use a `trustProxy(address, hop)` predicate to select trusted peers. Both `minahasa dev` and the compiled configuration used by `minahasa start` support the predicate.

### How Proxy Resolution Works

- The immediate socket peer is **hop `0`**.
- Minahasa walks `X-Forwarded-For` from **right to left** while each proxy hop returns `true`, using the first untrusted address (or the leftmost address if the entire chain is trusted) as `request.ip`.
- Configure each upstream proxy to append the address of its incoming peer.
- The trusted socket peer should set `X-Forwarded-Host` and `X-Forwarded-Proto` to the intended values; Minahasa reads their rightmost entries when using a trust function.
- Setting `trustProxy: true` preserves legacy behavior by accepting forwarding headers from any connection.

## Readiness & Graceful Shutdown

The underlying server exposes a readiness handler that returns JSON `{ "ready": true }` with status 200 or `{ "ready": false }` with status 503. A configured dependency check can use an `AbortSignal`; a configured timeout aborts it and returns 503. Without a timeout, the check has no deadline.

Register `/readyz`, `/livez`, or `/health` explicitly in your application. Use the server API to mount `app.readinessHandler`. Set `readinessTimeout` at the server level using a value in the range 1–2147483647 ms.

### Connection Draining

The underlying server can enter drain mode, making its readiness handler return 503 while existing requests continue. Its `close({ timeout })` waits for active connections and reports whether connections were forced closed. Valid close timeouts range from 0 to 2147483647 ms; `close()` without a timeout waits without that deadline. These operations are not exposed through the CLI host entry point.

To stop HTTP and release application resources, call `app.shutdown()` in standalone mode or register `onShutdown` with `defineApp()` in the CLI entry point. Minahasa waits for active handlers before running the cleanup. See [Server Lifecycle & Events](./server-lifecycle.md).

## HTTP Limits & Request Logging

### Body Size & Socket Timeouts

- **`maxBodyBytes`:** Defaults to `1 MiB`. Override it per route via route options or set a global nonnegative safe integer in the CLI configuration. The limit applies to JSON, text, forms, and uploads.
- **Node.js Listener Timeouts:** Set `http.headersTimeout`, `http.requestTimeout`, and `http.keepAliveTimeout` in milliseconds through the CLI configuration or the server constructor. Both `dev` and `start` load these options. See [Server & Host Options](./configuration.md).

### Request IDs & Completion Hooks

- Every incoming request receives a generated `request.id`, which is also emitted in the `X-Request-Id` response header.
- The underlying server accepts an `onRequestEnd` hook to observe request metadata; the CLI can load this hook from `minahasa.config.ts` or `minahasa.config.js`:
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

## CLI process logs

`minahasa start` prints a single banner after startup. A cluster banner appears only after all requested workers finish bootstrap. Worker failures, replacement attempts, reloads in development, and shutdown events carry process identifiers. See [Startup banner and worker logs](./minahasa-dev.md#startup-banner-and-worker-logs) for output labels.

All worker stdout and stderr lines receive a worker ID and PID prefix. Update log collectors that previously expected raw JSON lines from worker application logs to account for this prefix. The CLI keeps stdout and stderr separate.

## Measuring cluster performance

Measure single-process mode and several worker counts with the same workload and upstream. Record throughput, p95 latency, errors, aggregate CPU, total process memory, and serving-worker distribution. See [Cluster Integration & Performance](./cluster-performance.md) for the repeated Windows comparison, its limits, and a procedure to repeat it. More workers increase resource use and do not guarantee higher throughput.
