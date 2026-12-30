---
description: Review Minahasa release notes for new features, behavior changes, and bug fixes.
---

# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.0.16] - 2026-12-29

### Added

- Add message on invalid request validation error
- Add SSE support for openapi generation
- Add serveDir method on Router
- Support https and redirect http to https or dual mode http an https

### Fixed

- Remove prepublishOnly script

## [0.0.15] - 2026-12-21

### Added

- Declare CLI API version 1 in the package manifest so the standalone Minahasa CLI can validate the core selected by each project.

### Changed

- Repository examples use a global CLI by default. Applications that run the CLI through npm scripts can keep a compatible local installation.
- The standalone example runs directly through Node.js. OpenAPI generation still uses the CLI when requested.

## [0.0.14] - 2026-12-20

### Changed

- **Breaking:** Move the `minahasa` executable to `@minahasa.js/cli`. Install it separately; production deployments using `minahasa start` need it as a runtime dependency. Core remains usable without the CLI.
- Export `MinahasaError`, `minahasaDefaultOptions`, and `SingleApplicationManager` from the core entry point, and expose the existing server and application methods used by the CLI.

## [0.0.13] - 2026-12-19

### Changed

- **Breaking:** The default export is now the `minahasa(options?)` application factory. Import the standalone server class as named `Minahasa` instead.
- **Breaking:** `VirtualHost`, `VHostManager`, and host option types move to `@minahasa.js/virtual-host`. `VirtualHostRouterManager` is no longer exported; `app.router` remains available.
- See the [migration guide](https://minahasajs.bintvn.com/guide/migration-from-v0-0-12-to-v0-0-13) for upgrade steps. The companion releases for core v0.0.13 are `@minahasa.js/virtual-host@0.0.0`, `@minahasa.js/http-proxy@0.0.1`, `@minahasa.js/ws@0.0.1`, and `@minahasa.js/socket.io@0.0.1`.
- Support CLI entries with either a single `Application` or a virtual host map. Development reload validates replacements before pausing traffic and can restore the previous generation after an activation failure. OpenAPI and AsyncAPI generation support both entry forms without opening a listener.

- Support standalone `Minahasa` with a single application or an application manager, including constructor forms with or without server configuration. In single-application mode, routes can be registered directly on the server and port `0` reports the allocated port.

### Added

- Add standalone virtual host management through `@minahasa.js/virtual-host`, including hostname aliases, wildcard matching, and runtime host changes. The plugin requires a compatible `minahasa` version.

- Export `Application` and the `ApplicationOptions` type from the core package. `VirtualHost` extends `Application` and retains its host-specific options and behavior.

## [0.0.12] - 2026-12-18

### Fixed

- Allow HTTP-only applications to share a virtual host manager with independent listener cleanup, while keeping realtime mounts exclusive to one application.

- Reject CLI port zero during argument parsing and report the supported 1–65535 range consistently with listener validation. Direct server construction still supports OS-assigned ports.

- Preserve imported and local `require` bindings in development source snapshots. Resolve free CommonJS references using parser-aware transformation without adding a conflicting declaration.

### Changed

- Show application startup output after the ready banner in single-process and cluster mode. Failed startups still print their diagnostics.

- Refresh Next guide examples and the homepage with complete JavaScript entry points, a shared upload router and explicit app mounts, runnable schema modules, proxy exports and middleware setup, and consistent example ports. Clarify snippet context, alternative proxy mounts, browser-viewer prerequisites, and installation from an unreleased local checkout.

- Print one CLI startup banner with host, port, process mode, PID, and cluster worker count after all requested workers finish startup. Suppress worker banners and duplicate terminal clears. Identify supervisor and worker lifecycle events, and prefix worker stdout/stderr lines with worker ID and PID while preserving UTF-8 and stream backpressure.

- Coordinate CLI cluster shutdown through the primary, disabling restarts and draining workers before app, worker, and primary cleanup. Apply fixed 30-second worker and primary cleanup deadlines, terminate unresponsive processes, and report failures with status 1. Repeated shutdown requests share one operation.

- Share CLI bootstrap between `dev` and `start` for configuration, listener options, lifecycle, and shutdown. Stop generating `minahasa.server.js` and load compiled application modules directly. Replace direct launcher commands with `minahasa start` and rebuild older output that lacks a configuration module. Development now prefers the TypeScript entry point and accepts missing configuration. Both commands exit with status 1 on startup errors.

- Compile production configuration into a separate `.minahasa/minahasa.config.js` module, preserving callbacks and evaluating environment reads at startup. Reject conflicting configuration output filenames. Rebuild and deploy the complete output directory when upgrading.

### Added

- Mount WebSocket and Socket.IO adapters on virtual hosts and routers, with per-mount sessions, typed engine lookup, and lifecycle cleanup on shutdown and reload. Export per-host AsyncAPI 3.1.0 with `minahasa generate asyncapi` and include enabled HTTP transports in OpenAPI.

- Add dedicated guides for the `@minahasa.js/ws` and `@minahasa.js/socket.io` plugins, including message contracts, transport options, and deployment considerations.

- Allow `Schema.toJSONSchema()` callers to select a target JSON Schema dialect; the default remains `draft-2020-12`.

- Complete the Next cluster documentation review with a required/optional migration checklist, production environment-file loading, resource-budget guidance, example cluster prerequisites, and discoverable production-start help. Keep benchmark platform and runtime limits explicit.

- Document repeated local cluster performance measurements, integration coverage for virtual hosts and the HTTP/WebSocket proxy plugin, and migration verification from v0.0.11. Include throughput, p95 latency, errors, aggregate CPU/RSS, Windows connection-distribution limits, and isolated verification of the upstream Node.js/libuv exit issue with guidance to use a patched Windows runtime.

- Coordinate development cluster reloads through one primary watcher and shared source snapshots. Prepare all workers before pausing traffic, drain app handlers, replace app resources, and resume after activation. Roll back rejected replacements, queue rapid changes, and preserve process hooks and singleton jobs across reloads.

- Add CLI primary and worker lifecycle hooks to `defineConfig()`, with ordered startup, cleanup after partial failures, and at-most-once process cleanup. Keep existing `defineApp()` hooks and avoid importing the application in the primary. Worker replacement leaves primary jobs running. Normal cluster shutdown awaits worker cleanup before primary cleanup.

- Run CLI clusters with a primary that checks the port once and workers that each start Minahasa on the same address. Monitor worker readiness and replace unexpected exits with a limit of five replacements per worker slot in 60 seconds. Stop the cluster with status 1 on repeated failure. Intentional worker stops are not replaced. Development reload is coordinated by the primary.

- Add typed CLI cluster configuration and shared `--workers` parsing for `dev` and `start`. Validate positive integer counts and `auto`, resolve CLI overrides before startup, and keep single-process execution when cluster is disabled. Single-process execution remains the default.

- Export `defineConfig()` for typed TypeScript, JavaScript ESM, and CommonJS configuration. Existing plain configuration objects remain supported. See the Next migration guide for examples.

## [0.0.11] - 2026-12-17

### Fixed

- Accept valid listener ports passed to `minahasa start --port`. Run `minahasa build` again to regenerate existing production launchers.
- Exit with status `1` when `minahasa start` cannot bind an occupied port in a CommonJS build.

## [0.0.10] - 2026-12-17

### Removed

- **Breaking.** Move the built-in reverse proxy to `@minahasa.js/http-proxy`. Replace `Router.proxy()` and `VirtualHost.proxy()` with `.use(path, proxy(target, options))` and import `proxy` and `ProxyOptions` from the plugin.

## [0.0.9] - 2026-12-17

### Added

- Configure upstream connection limits across proxy mounts with a shared HTTP or HTTPS `agent`.

- Load project `.env*` files into `process.env` with `envLoader` when `minahasa dev` starts. Existing application environment variables take precedence, and the startup banner lists the files loaded.
- Register typed lifecycle callbacks for CLI applications with `defineApp({ vhosts, onStartup, onShutdown })`. The CLI awaits startup before constructing Minahasa or activating reloaded hosts. Standalone applications can call `app.shutdown()` to drain HTTP and await their shutdown listeners.
- Use TypeORM in the advanced example. Register entities from all modules before initializing the MySQL data source, then close the pool during graceful shutdown.
- Publish named JSON request and response schemas in OpenAPI `components.schemas` with Zod metadata such as `.meta({ 'x-minahasa-model': 'User' })`. Direct responses and array items can share the same component, which appears in Scalar's Models section.
- Mount public directories with `VirtualHost.serveDir(prefix, root, options?)`. Stream files from disk with `HEAD` and byte-range support, show a directory listing when no index is present, and enable SPA fallback for client-side routes with `spa: true`.
- Play audio and video in a full-screen preview from directory listings. Other file rows offer **Download**. Set `mediaPlayback: false` on a `.serveDir()` mount to serve audio and video as downloads.
- Add canonical URLs to directory listings and dedicated `?watch=1` video pages. The full-screen audio and video previews include a **Download** button for the original file.
- Add port checker on dev and prod
- Stream requests to HTTP and HTTPS upstreams with `proxy()`, `VirtualHost.proxy()`, and `Router.proxy()`. Mount a proxy per host or path with optional prefix stripping, path rewrites, request filters, timeouts, and upload limits.
- Enable WebSocket upgrades per proxy mount with `ws: true`. Upgrade requests use the host's normal router and middleware, and proxied WebSockets disconnect on reload or shutdown.

### Changed

- Index exact and wildcard hostnames and cache catch-all and default hosts. Extend the index as virtual hosts are registered.
- Wait for an upstream socket before reading a proxied upload queued by an HTTP agent.

- **Breaking** — The `shutdown` event now runs after the HTTP listener closes and active request handlers finish. Move any work that must run before draining out of the shutdown listener.
- During `minahasa dev` reloads, wait for active requests to finish and run the old application's `onShutdown()` before logging `Reloaded` and running the new application's `onStartup()`. New requests receive HTTP 503 while the application restarts. The CLI cleans up discarded replacements and attempts to restore the previous application if the new startup fails.
- The OpenAPI CLI runs application cleanup when document generation finishes.

### Fixed

- Fix bug banner clear screen
- Fix Minahasa CLI not read user tsconfig.json

## [0.0.8] - 2026-12-15

### Fixed

- Enable graceful shutdown on `SIGINT` and `SIGTERM` for ESM and CommonJS launchers used by `minahasa start`, allowing active HTTP responses to finish before the server exits.

## [0.0.7] - 2026-12-14

### Fixed

- Openapi webhook object.
- Reject duplicate OpenAPI tag names, conflicting license fields, invalid component names, malformed terms-of-service URI references, and parameter styles that do not match their locations. Valid relative terms-of-service references are supported.
- Validate a single query value as a one-item array when the route schema defines a repeated query parameter.
- Reject OpenAPI paths when an earlier templated route can intercept the same method and concrete path.

## [0.0.6] - 2026-12-14

### Added

- Start a development listener and reload virtual hosts on source changes with `minahasa dev`.
- Build TypeScript, JavaScript ESM, and JavaScript CommonJS applications with `minahasa build`. The CLI writes minified output and a server launcher to `.minahasa/`.
- Configure the development listener and production build with `minahasa.config.ts` or `minahasa.config.js`.
- Run the built server with `minahasa start`. Use `-p` (`--port`) and `-h` (`--host`) to override the listener address.

### Changed

- **Breaking** — Rename `MinahasaOptions` to `MinahasaConfig`. Pass server options and a `VHostManager` to the `Minahasa` constructor and call `listen()` without arguments.
- **Breaking** — Replace `app.vhost` with standalone `VirtualHost` instances. Export the host collection from `src/minahasa.ts` or `app/minahasa.js` for CLI applications.
- **Breaking** — Run `minahasa generate openapi` from the application root. It discovers the host entry point automatically.

### Removed

- **Breaking** — Remove the bundled OpenAPI viewer and `docsEndpoint` option. Consumer apps can serve their own viewer using the existing OpenAPI JSON endpoint.

## [0.0.5] - 2026-12-11

### FIXED

- Fix route 404 not found

## [0.0.4] - 2026-12-11

### Changed

- **Breaking** — Generate OpenAPI 3.2.1 documents instead of 3.1.2 across the HTTP endpoint, standalone file generation, and CLI. Consumers must support OpenAPI 3.2.

### Added

- Read multipart and URL-encoded forms with `request.formData()` and retrieve uploaded files with `request.file()` or `request.files()`.
- Serve inline files with `response.sendFile()` or attachments with `response.download()`. Local files, byte arrays, and blobs support single byte ranges for `GET` responses.
- Add the **File Uploads & Responses** guide to the latest VitePress documentation.
- Register `QUERY`, `TRACE`, and additional Node-supported HTTP methods with `query()`, `trace()`, and `route(method, path, ...)` on routers and virtual hosts. QUERY supports typed body validation and per-route limits; TRACE rejects request content and body declarations.
- Describe additional methods with OpenAPI `additionalOperations`, and support whole-query parameters, reusable media types, streaming item schemas, positional multipart encoding, hierarchical tags, named servers, and data/serialized examples.
- Add permanent ESM/CommonJS routing and OpenAPI tests, consumer type checks, and offline structural validation against the official OpenAPI 3.2 schema.
- Add docs to package

## [0.0.3] - 2026-12-09

### Added

- Add changelog
- Initial functional implementation of the Openapi
- Initial minahasa CLI
- Initial functional implementation of `minahasa generate openapi` command
- Configure a graceful shutdown deadline with `app.close({ timeout })`. Active connections can finish until the deadline, and the result reports whether any connections were forced closed.
- Configure `maxBodyBytes` for `request.text()`, `request.json()`, and body validation. Route options can override the application limit. Configure HTTP receive and keep-alive timeouts with the application's `http` option.
- Correlate requests with a generated `request.id` and `X-Request-Id` response header. The optional `onRequestEnd` hook reports timing, routing, status, and completion or abort without exposing request headers or bodies.
- Mount `app.readinessHandler` on a virtual host with `host.get('/readyz', app.readinessHandler)`. It returns 503 when `readinessCheck` fails or drain begins. Call `app.beginDrain()` to mark readiness unavailable before closing the listener.
- Set `readinessTimeout` to bound dependency checks. A timed-out probe returns HTTP 503 and aborts the signal passed to `readinessCheck`.
- Restrict forwarded metadata to trusted proxy addresses and hops with a `trustProxy(address, hop)` function. Client IP resolution stops when the chain reaches an untrusted address.
- Verify a single SHA-256-checked npm tarball with JavaScript and TypeScript consumers in ESM and CommonJS on Linux and Windows. CI saves the scenario and dependency advisory reports and publishes the tested tarball on a matching version tag.

### Changed

- **Breaking** — Create the default host explicitly with `server.vhost.create({ default: true })` and register routes, middleware, routers, and error and 404 handlers on the returned host.
- **Breaking** — Configure `openapi` in `server.vhost.create()` for each host that serves an OpenAPI document.

### Fixed

- Handle bracketed IPv6 addresses in HTTP request hosts.
- Make concurrent `listen()` calls share the same bind result, including errors.
- Keep `app.listening` in sync with the HTTP listener after closing and restarting.
- Fix the README's Zod route validation example and preserve the `number` type of the validated `page` query parameter.
- Document the available `minahasa generate openapi` command in the README.
- Make `printBanner: true` show the startup banner and `printBanner: false` silence it.
- Show the bound port in the startup banner when the configured port is `0`.
- Document both ESM and CommonJS package entry points in the README.
- Replace outdated README test commands with the repository's typecheck and build commands.
- Return a generic fallback HTTP 500 response when an exception goes unhandled. Custom `onError` handlers can still define the response.
- Reset the content type and length of a pending response before sending fallback HTTP 500 JSON.
- Apply the active route's body limit when a Minahasa application and its routers mix ESM and CommonJS.
- Keep text files on LF in Windows checkouts so the release format check can run with `core.autocrlf=true`.
- Pass ordinary `OPTIONS` requests through CORS middleware to their registered handlers.
- Allow `app.listen()` to restart after the returned Node.js server is closed directly.
- Report the native HTTP 408 status in `onRequestEnd` when an incomplete request body times out.
- Include the matched route in `onRequestEnd` when a Minahasa application and its routers mix ESM and CommonJS.
- Generate OpenAPI documents for the virtual-host example without starting an HTTP listener.
- Import `Router` from the public `minahasa` entry point so the example builds with the published package.

## [0.0.2] - 2026-12-08

### Fixed

- Fixed an issue where reading the package version always returned `null`.

## [0.0.1] - 2026-12-08

### Added

- Initial functional implementation of the package with core APIs and TypeScript type definitions (pre-production preview).

## [0.0.0] - 2026-12-08

### Added

- Initial project setup and package scaffolding.
