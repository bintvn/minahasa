---
description: Preview the unreleased global CLI migration and deployment workflow.
---

# Global CLI migration preview

::: warning Unreleased candidate
This describes the global CLI candidate in the repositories, not the currently published `latest` packages. The existing [Getting Started guide](/guide/getting-started) describes the released workflow. Do not assume `npm create minahasa@latest` or `@minahasa.js/cli@latest` contains this candidate until the releases are published.
:::

## Create and run a project

After compatible candidate releases are published, use Node.js 24.15.0 or later and npm:

```sh
npm create minahasa@latest
```

Choose a new project name and the TypeScript, JavaScript CommonJS, or JavaScript ESM template. The initializer validates the target first, then checks the active npm global installation. If the CLI is missing it installs it globally without asking. If a compatible update is available, it offers the displayed version; the default is Yes. It never downgrades a newer installation.

When the CLI is ready, **Install dependencies and start the development server?** installs dependencies and starts dev on Yes. No creates the project and prints manual steps. If the CLI cannot be installed or verified, the initializer explains recovery, still creates the project and offers to install project dependencies only; it does not start dev. Cancelling is different from No. A global installation already completed is retained.

```sh
cd my-minahasa-app
npm install
npm run dev
```

The candidate templates do not add the CLI to the application dependencies. Ensure the global executable is on PATH before running scripts. The TypeScript template supplies its own compiler; other TypeScript projects must install `typescript` and appropriate Node.js types locally or use a workspace compiler.

```sh
minahasa info
npm run dev -- --workers 2
npm run build
npm start
```

`info` reports the CLI and project core without running the application. `dev` reloads changes; `--workers 2` enables cluster mode. Build prepares `.minahasa/`, and start runs the built application. Enable OpenAPI before running `npm run generate:openapi`; `minahasa generate asyncapi` similarly requires an enabled AsyncAPI configuration. See [development](/guide/minahasa-dev), [build](/guide/minahasa-build), [OpenAPI](/guide/openapi-cli), and [realtime](/guide/realtime) for the application configuration.

## Install and resolve the CLI

Once a compatible global CLI is published, install it with `npm install -g @minahasa.js/cli@latest`. Check `npm root -g`, the global npm bin directory on PATH, and `minahasa --version`. Open a new terminal if PATH changes are needed. Use the npm installation associated with the Node.js environment you actually run; do not use elevated privileges or modify PATH permanently without understanding your environment.

A local CLI is supported too: install a compatible released version as a dev dependency for development and builds, or as a production dependency when `npm start` invokes it after `npm ci --omit=dev`. Pin the chosen released version in the manifest and lockfile. `npm run` chooses a local executable first; direct terminal commands follow PATH. There is no automatic delegation between local and global installations. Both resolve core from the active project, not from the CLI package or a global core installation.

Core declares `minahasa.cliApiVersion` in its package manifest; the CLI declares `minahasa.supportedCliApiVersions`. The candidate supports API 1. Core exactly `0.0.14` without this field is treated as API 1; another version without the field, a malformed field, or an unsupported API is rejected. Core `0.0.13` and CLI `0.0.0`/`0.0.1` do not implement the new global workflow. Plugins still declare their own core peer requirements: install mutually compatible core and plugin versions independently of the CLI.

## Updates during CLI use

For eligible interactive commands, the candidate checks the active npm registry before running the command. Successful metadata is cached outside the project for one hour; the running version is compared again on each invocation. No message appears when there is no newer version. A verified global installation offers a compatible update, showing the installed and target versions and a changelog link when available. Explicit Yes installs that exact version and restarts once with the original arguments, working directory and terminal; the original process does not also run the command. No postpones that version for 24 hours. Enter continues without recording a rejection; Ctrl+C cancels.

For a local installation, the CLI only shows a notice and a manual update command; it does not change the manifest or lockfile. If the installation origin cannot be verified, follow its manual advice. Offline, timeout or failed update does not block a command if the remaining CLI is verified and compatible; otherwise follow the reported recovery steps. Incompatible core commands remain blocked, while `minahasa info` remains available for diagnosis.

`start`, explicit help and version, production, CI, non-interactive or redirected sessions, cluster workers, reloads and the child launched after an update skip the check. The initializer checks the global CLI itself and its automatic dev child skips a duplicate check. Subsequent manual invocations check normally. To opt out for one command, use `minahasa --no-update-check info`, or set `MINAHASA_CLI_NO_UPDATE_CHECK=1` in the process environment. These options do not bypass core compatibility validation.

## Migrate an existing project

1. Record the current dependency versions and lockfile. Confirm the new CLI and the core/plugin combination are available and compatible before changing a working installation.
2. Install the compatible global CLI, verify PATH, and run `minahasa info` from the project. For a local override, update the local CLI instead and retain its dependency type. `npm run` will continue to prefer it.
3. If switching to global execution, remove the local CLI only after updating the lockfile and ensuring every environment running the scripts has the compatible global executable. Keep TypeScript available for builds. Existing `dev`, `build`, `start`, and generation scripts can continue to call `minahasa`.
4. Test dev, build, generation if used, and production startup. If the CLI is missing, inspect PATH and `npm root -g`; if compatibility fails, use `minahasa info`, inspect the project core and plugin peers, and install a compatible CLI or restore the previous manifest and lockfile. For core `0.0.13`, first follow the [0.0.13 to 0.0.14 migration](/guide/migration-from-v0-0-13-to-v0-0-14).

The repository examples use the candidate global CLI; install their dependencies and run their scripts from each example directory. The standalone example starts its server without the CLI, though its generation script uses it. The published Latest guide may describe an older local-CLI setup.

## CI and production

In CI, install a specific **published compatible** global CLI version explicitly rather than relying on a moving `latest` tag, then run `npm ci`, build and tests. CI skips update prompts. For a multi-stage Docker build, install that pinned CLI and build dependencies in the build stage. Copy the built application and required production dependencies into the runtime stage. If the runtime command is `minahasa start`, install the same compatible CLI in the runtime image as well and ensure its bin directory is on PATH. Alternatively, put the CLI in the project's production dependencies and install those with `npm ci --omit=dev`; do not rely on a dev dependency surviving that command. A standalone server that starts itself needs core and its runtime dependencies, not the CLI, in the runtime image.

Validate your own image, Node version, lockfile, entrypoint and platform in CI. These deployment instructions are a checklist; the candidate documentation has not itself established a real Docker or hosted CI run.
