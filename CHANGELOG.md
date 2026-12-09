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
- Initial `minahasa dev` command

### Changed

- **Breaking** — Create the default host explicitly with `server.vhost.create({ default: true })` and register routes, middleware, routers, and error and 404 handlers on the returned host.
- **Breaking** — Configure `openapi` in `server.vhost.create()` for each host that serves an OpenAPI document.
- Add host and port parameters on Minahasa.listen()

## [0.0.2] - 2026-12-08

### Fixed

- Fixed an issue where reading the package version always returned `null`.

## [0.0.1] - 2026-12-08

### Added

- Initial functional implementation of the package with core APIs and TypeScript type definitions (pre-production preview).

## [0.0.0] - 2026-12-08

### Added

- Initial project setup and package scaffolding.
