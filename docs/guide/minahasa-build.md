---
description: Build a TypeScript or JavaScript Minahasa application and run the generated production launcher.
---

# minahasa build

Prepare a Minahasa application for production from TypeScript or JavaScript.

## Set up the build

Install Minahasa in the application package. npm installs esbuild with Minahasa
for build-time minification.

```sh
npm install minahasa@0.0.10
```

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

Both builds generate `.minahasa/minahasa.server.js` with the settings from
`minahasa.config.ts`, or from `minahasa.config.js` if the TypeScript file is absent.
Export the host collection as the default export for ESM or via `module.exports` for CommonJS.
The build embeds configuration values in the launcher. Use plain data in build configuration.
Use the server API directly when production configuration needs callbacks.
The build minifies JavaScript files in `.minahasa/` and preserves their module format.
Deploy `.minahasa/` with the project's `package.json` and runtime dependencies.
`minahasa start` sets `NODE_ENV=production` and `MINAHASA_PRODUCTION=true` before
running the generated entry point.

Use `-p, --port` and `-h, --host` to override the listener address.

```sh
npm start -- -p 8080 -h 127.0.0.1
```

If PowerShell runs `npm.ps1`, quote the separator.

```powershell
npm start '--' -p 8080 -h 127.0.0.1
```

For each omitted flag, the server uses the value embedded at build time, then the
framework default (`localhost` for the host or `3000` for the port). Rebuild existing
artifacts once to enable the listener overrides.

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
