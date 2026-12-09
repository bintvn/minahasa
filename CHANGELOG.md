# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Add changelog
- Initial functional implementation of the Openapi
- Initial minahasa CLI
- Initial functional implementation of `minahasa generate openapi` command
- Configure a graceful shutdown deadline with `app.close({ timeout })`. Active connections can finish until the deadline, and the result reports whether any connections were forced closed.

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

## [0.0.2] - 2026-12-08

### Fixed

- Fixed an issue where reading the package version always returned `null`.

## [0.0.1] - 2026-12-08

### Added

- Initial functional implementation of the package with core APIs and TypeScript type definitions (pre-production preview).

## [0.0.0] - 2026-12-08

### Added

- Initial project setup and package scaffolding.
