---
description: Build a TypeScript or JavaScript Minahasa application and run the compiled application through the CLI.
---

# minahasa build

Prepare a Minahasa application for production from TypeScript or JavaScript.

## Set up the build

Install Minahasa and the separate CLI in the application package. The CLI includes esbuild for build-time minification.

Run this command from the consumer application's root once the target versions are available on npm. See [Repository Examples](./examples.md) for local setup and the [migration guide](./migration-from-v0-0-13-to-v0-0-14.md) before upgrading existing output.

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14
npm install --save-dev --save-exact @minahasa.js/cli@0.0.0
```

If production uses `minahasa start` after `npm ci --omit=dev`, install the CLI as a regular dependency instead: `npm install --save-prod --save-exact @minahasa.js/cli@0.0.0`.

For a TypeScript project, also install the compiler and Node.js types.

```sh
npm install --save-dev typescript @types/node
```

The CLI looks for `tsc` in the application package first. It also accepts a shared
installation in a workspace that lists the application as a member.

Add the `build` and `start` scripts to `package.json`.

```json
{
  "scripts": {
    "build": "minahasa build",
    "start": "minahasa start"
  }
}
```

## Build and start the server

From the application root, build the app and start the production server.

```sh
npm run build
npm start
```

For TypeScript, the build reads `tsconfig.json` and compiles `src/` into `.minahasa/`.
For JavaScript, the build detects `app/minahasa.js` and copies the contents of
`app/` directly into `.minahasa/`. A project with both entry points builds
`src/minahasa.ts`. Use explicit relative import paths such as `./routes/index.js`
in JavaScript ESM projects so Node can resolve them at runtime.

Both builds generate separate application and configuration modules.

- `.minahasa/minahasa.js` contains the application entry point.
- `.minahasa/minahasa.config.js` contains the compiled configuration.

`minahasa start` loads both modules and creates the server through the same internal bootstrap used by `minahasa dev`. No launcher is generated.

Export a `defineApp({ app })` or `defineApp({ vhosts })` definition as the default export for ESM or via `module.exports` for CommonJS. See [the development entry point](./minahasa-dev.md#set-up-the-entry-point) for both modes.
The build compiles `minahasa.config.ts`, or `minahasa.config.js` if the TypeScript file is absent.
If neither exists, it generates an empty configuration and the server uses framework defaults.
The name `minahasa.config.js` is reserved at the root of the application output.

Configuration is compiled as a module, preserving callbacks such as `onRequestEnd`, `readinessCheck`, and `trustProxy` predicates.
Static local imports are bundled into that module. Package imports remain external and must be installed at runtime.
Configuration is evaluated when starting the server. Values read from `process.env` therefore use the runtime environment instead of being captured during the build.
The CLI loads production environment files before importing the configuration and application.
A configuration must export an object. An invalid export fails startup.
esbuild compiles configuration TypeScript without type checking, so include the source configuration in your project's separate type check.

Bundling does not copy files accessed through filesystem calls or computed imports. Deploy any required runtime files explicitly, and use paths valid from the compiled output for paths based on `import.meta.url` or `__dirname`.
The build minifies JavaScript files in `.minahasa/` and preserves their module format.
Deploy the entire `.minahasa/` directory with the project's `package.json` and runtime dependencies.
`minahasa start` sets `NODE_ENV=production` and `MINAHASA_PRODUCTION=true` before importing the configuration and application.
See [Migration from v0.0.12 to v0.0.13](./migration-from-v0-0-12-to-v0-0-13.md) before upgrading existing deployment artifacts.

Use `-p, --port` and `-h, --host` to override the listener address.

CLI listener ports must be integers from 1 through 65535. `minahasa start --help` lists production options. Production does not watch source files.

```sh
npm start -- -p 8080 -h 127.0.0.1
```

If PowerShell runs `npm.ps1`, quote the separator.

```powershell
npm start '--' -p 8080 -h 127.0.0.1
```

For each omitted flag, the server uses the value in the compiled configuration, then the
framework default (`localhost` for the host or `3000` for the port). Rebuild existing
artifacts once to enable the listener overrides.

Production also accepts `minahasa start --workers <count>`. Worker selection and validation match development and use the compiled configuration. Cluster mode starts a primary and the requested worker count on one shared listener address. The primary monitors workers and replaces unexpected exits within a bounded restart budget. See [CLI cluster configuration](./configuration.md#cli-cluster-configuration).

## Build errors

The CLI prints TypeScript diagnostics and returns the compiler's exit code. If the CLI cannot find a TypeScript installation for the project, it exits with code `1` and prints the following message.

```text
TypeScript is not installed in this project. Run npm i -D typescript and try again.
```

A missing or invalid compiler is reported as a build error. The CLI forwards
compiler diagnostics and exit codes and reports termination by a signal as a failure.
After a successful build, run `npx minahasa generate openapi` to generate documents.
See [OpenAPI CLI](./openapi-cli.md) for entry point discovery.

Run `npm run build -- --help` for command help.
