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

Add the `build` script to `package.json`.

```json
{
  "scripts": {
    "build": "minahasa build"
  }
}
```

## Configure the output

TypeScript finds `tsconfig.json` from the working directory. Set `rootDir`, `outDir`, and `include` to select source files and control where the compiler emits them.

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "module": "NodeNext",
    "rootDir": "./src",
    "outDir": "./dist",
    "types": ["node"],
    "noEmitOnError": true
  },
  "include": ["src/**/*.ts"]
}
```

Run the build from the application root.

```sh
npm run build
```

With this configuration, TypeScript compiles `src/minahasa.ts` to `dist/minahasa.js`.

## Build errors

The CLI prints TypeScript diagnostics and returns the compiler's exit code. If the CLI cannot find a TypeScript installation for the project, it exits with code `1` and prints the following message.

```text
TypeScript is not installed in this project. Run npm i -D typescript and try again.
```

A missing or invalid compiler is reported as a build error. Compiler diagnostics and exit codes are forwarded; a compiler terminated by a signal is reported as a failure. After a successful build, run `npx minahasa generate openapi` to generate documents from `dist/minahasa.js`. See [OpenAPI CLI](./openapi-cli.md).

Run `npm run build -- --help` for command help.
