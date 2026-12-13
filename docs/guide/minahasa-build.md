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
`.minahasa/minahasa.server.js` using the settings in `minahasa.config.ts` when present.
`minahasa start` runs that entry point with `NODE_ENV=production`. The server uses
the host and port settings captured at build time.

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
