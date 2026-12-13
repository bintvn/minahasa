# Server & Host Options

Pass listener and lifecycle options to `new Minahasa()`. Configure individual hosts with `app.vhost.create()`.

## Server options

| Option             | Default           | Behavior                                                                                                                   |
| ------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `host`             | `'localhost'`     | Listener bind address.                                                                                                     |
| `port`             | `3000`            | Listener port. Use `0` to let the OS allocate one.                                                                         |
| `xPoweredBy`       | `'MinahasaJS'`    | Default `X-Powered-By` value. Use `false` to suppress it.                                                                  |
| `trustProxy`       | `false`           | Controls which peers can supply forwarding headers. See [Trusted Proxies](./production-and-operations.md#trusted-proxies). |
| `maxBodyBytes`     | `1048576` (1 MiB) | Byte limit for body helpers and JSON body validation. An individual route can override it.                                 |
| `http`             | `{}`              | Node.js listener timeout options in milliseconds.                                                                          |
| `onRequestEnd`     | Unset             | Receives metadata for finished and aborted requests.                                                                       |
| `readinessCheck`   | Unset             | Optional dependency check for `app.readinessHandler`.                                                                      |
| `readinessTimeout` | Unset             | Milliseconds to wait before aborting the dependency check. An unset value lets the check finish without a deadline.        |

Under `http`, set `headersTimeout`, `requestTimeout`, or `keepAliveTimeout` to override Node.js defaults. Minahasa sets the default `connectionsCheckingInterval` to at most 30,000 ms and shortens it to match any smaller configured header or request timeout. Set `connectionsCheckingInterval` explicitly to override this interval.

## Virtual host options

| Option       | Default   | Behavior                                                                                                         |
| ------------ | --------- | ---------------------------------------------------------------------------------------------------------------- |
| `host`       | Unset     | One hostname or an array of aliases. Supports exact names, `*.example.test`, and `*`.                            |
| `default`    | `false`   | Enables fallback selection when no hostname pattern matches.                                                     |
| `autoStart`  | `true`    | Starts the virtual host in an active state. Call `host.start()` to activate one created with `autoStart: false`. |
| `openapi`    | Disabled  | `true` serves the host's document at `GET /openapi.json`. An object supplies host-specific options.              |
| `xPoweredBy` | Inherited | Overrides the server-level `X-Powered-By` setting for this host.                                                 |

Minahasa selects an exact match first, then a wildcard suffix, then a `*` catch-all, then the default host. A default host also gets the configured listener hostname and local aliases, with wildcard bind addresses excluded. See [Virtual Hosts & Routing](./virtual-hosts-and-routing.md) for host registration and router prefixes.

## Listener lifecycle

`await app.listen()` returns the Node.js server. Use `app.beginDrain()` to mark the app as unready while it continues serving traffic. Use `await app.close({ timeout })` to bound the wait for active connections in milliseconds and inspect the returned `forced` flag. See [Connection Draining](./production-and-operations.md#connection-draining) for the deployment sequence.
