# minahasa build

Compile the current TypeScript project with `tsc`.

::: info Unreleased
Use a Minahasa build that includes this command. See the [Unreleased changelog](./changelog.md#unreleased).
:::

## Set up the build

Install TypeScript and the Node.js type declarations in the application package.

```sh
npm i -D typescript @types/node
```

The CLI looks for `tsc` in the application package first. It also accepts a shared installation in a workspace that lists the application as a member.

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

The build reads `tsconfig.json`, compiles `src/` into `.minahasa/`, and generates
`.minahasa/minahasa.server.js` with the settings from `minahasa.config.ts`, or from
`minahasa.config.js` if the TypeScript file is absent. `minahasa start` sets
`NODE_ENV=production` and `MINAHASA_PRODUCTION=true` before running that entry point.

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
After a successful build, run `npx minahasa generate openapi` to generate documents
from `.minahasa/minahasa.js`. See [OpenAPI CLI](./openapi-cli.md).

Run `npm run build -- --help` for command help.
