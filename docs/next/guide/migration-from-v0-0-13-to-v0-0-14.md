---
description: Upgrade Minahasa and install the separate CLI for development or production.
---

# Migration from v0.0.13 to v0.0.14

Minahasa 0.0.14 moves the `minahasa` executable out of core into `@minahasa.js/cli`. This is a breaking change for projects that use CLI commands. Core can still be installed and used alone through its API. The command names, configuration format, and existing npm scripts remain valid once the compatible CLI is installed. ESM and CommonJS applications remain supported.

Use the commands below when these versions are available in the registry. For an unreleased candidate, install matching package archives together instead; see [Repository Examples](./examples.md#installation-from-package-archives).

## Compatible versions

| Package                     | Target version                    |
| --------------------------- | --------------------------------- |
| `minahasa`                  | `0.0.14`                          |
| `@minahasa.js/cli`          | `0.0.1` (peer: `minahasa@0.0.14`) |
| `@minahasa.js/virtual-host` | `0.0.1`                           |
| `@minahasa.js/http-proxy`   | `0.0.2`                           |
| `@minahasa.js/ws`           | `0.0.2`                           |
| `@minahasa.js/socket.io`    | `0.0.2`                           |

The plugins retain their earlier core peer ranges as well. WS requires `ws@8.23.3`; Socket.IO requires `socket.io@4.8.4` and `engine.io@6.6.13`.

## Upgrade a CLI project

Previously, installing `minahasa@0.0.13` supplied the executable. Upgrade core and every plugin used by your project together so npm can resolve compatible peer dependencies. For example, for a project using all four plugins:

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14 "@minahasa.js/virtual-host@0.0.1" "@minahasa.js/http-proxy@0.0.2" "@minahasa.js/ws@0.0.2" ws@8.23.3 "@minahasa.js/socket.io@0.0.2" socket.io@4.8.4 engine.io@6.6.13
npm install --save-dev --save-exact @minahasa.js/cli@0.0.1
```

Omit plugins and transports your application does not use. For TypeScript projects, install TypeScript in the consuming project (`npm install -D typescript @types/node`); the CLI uses that compiler or a shared installation in a workspace containing the project. JavaScript builds do not require a TypeScript compiler.

Existing scripts such as these need no change:

```json
{
  "scripts": {
    "dev": "minahasa dev",
    "build": "minahasa build",
    "start": "minahasa start",
    "generate:openapi": "minahasa generate openapi",
    "generate:asyncapi": "minahasa generate asyncapi"
  }
}
```

The CLI supports a single `defineApp({ app })` application or `defineApp({ vhosts })`, as well as existing host maps. `minahasa dev` watches the application directory and reloads it; `minahasa build` prepares TypeScript or JavaScript output; `minahasa start` loads that output. The generators import the JavaScript entry in `app/` or `.minahasa/` and write enabled documents without starting a listener. See [development](./minahasa-dev.md), [build and start](./minahasa-build.md), [OpenAPI](./openapi-cli.md), and [AsyncAPI](./realtime.md#openapi-and-asyncapi).

`dev` and `start` accept `-h, --host <string>`, `-p, --port <number>`, and `--workers <count>` (a positive integer or `auto`), as well as `--help`. Defaults remain `localhost:3000` and single-process mode. Configuration, environment loading, application lifecycle and cluster behavior remain as described in the [configuration](./configuration.md), [environment](./environment-variables.md), and [lifecycle](./server-lifecycle.md) guides. `minahasa --version` reports the CLI version; the startup banner reports the core version.

### Production installations

If production invokes `minahasa start`, the CLI must remain installed after production dependency pruning. Install it as a regular dependency instead of a dev dependency:

```sh
npm install --save-prod --save-exact @minahasa.js/cli@0.0.1
npm ci --omit=dev
npm start
```

Build before omitting development dependencies if the build needs TypeScript. Deploy the complete `.minahasa/` directory and runtime dependencies.

## Standalone production without the CLI

Applications that construct and start `Minahasa` themselves only need core at runtime. For example, keep the CLI in `devDependencies` if it is used for generation, and use `node dist/app.js` as the production start script. Install required runtime plugins as regular dependencies. After building, `npm ci --omit=dev` removes the CLI but leaves core and runtime plugins available. See the [standalone example](./examples.md).

## Public API

Core adds root exports `MinahasaError`, `minahasaDefaultOptions`, and `SingleApplicationManager`. Existing `printBanner` and `portChecker` exports remain available. Existing server and application methods used by the CLI are now included in public declarations. These additions do not require changes to existing application imports.

## Verify and troubleshoot

- Check `npm ls minahasa @minahasa.js/cli` and confirm the CLI peer matches core.
- Run your existing development, build, start and generation scripts; check the generated OpenAPI and AsyncAPI documents where enabled.
- Test production with `npm ci --omit=dev` and the actual start command. Confirm configuration, environment, lifecycle hooks, cluster workers and plugin behavior in your deployment.
- If `minahasa` is not found, install the CLI in the package running the script; for production start, move it to dependencies and reinstall.
- If npm reports a peer conflict, upgrade core and the plugins in the same command using compatible versions.
- If the build reports that TypeScript is missing, install it in the consumer project or its containing workspace. Rebuild before starting if the output is missing or stale.
