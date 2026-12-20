---
description: Configure environment variables for Minahasa, including env file precedence and variable expansion.
---

# Environment Variables

`minahasa dev` sets `NODE_ENV=development`; `minahasa start` sets `NODE_ENV=production`. Both commands load `.env` files into `process.env` before evaluating the server configuration and application entry point. Put the files in the application root alongside `package.json` and run the command from that directory.

## Load order

The CLI checks these sources in order and uses the first value it finds for each application variable.

1. An existing value in `process.env`, such as one supplied by your shell
2. `.env.development.local`
3. `.env.local`
4. `.env.development`
5. `.env`

Each file is optional. The `Env` line in the startup banner lists the filenames loaded. Restart `minahasa dev` after editing a `.env` file to apply the new values.

For `start`, the equivalent file order is `.env.production.local`, `.env.local`, `.env.production`, then `.env`, after existing process variables. Restart the CLI after changing these files. Production configuration environment reads run at startup, so changing a runtime variable does not require rebuilding the configuration module. In cluster mode, workers inherit the primary's resolved environment. Source reload does not reload environment files.

## Configure a development server

Use the TypeScript app and `dev` script from [Getting Started](./getting-started.md#minimal-setup). The generated `.env` already sets `APP_NAME` to your project name. Add the following values to it and create `.env.development.local` alongside the app's `package.json`.

```dotenv [.env]
APP_PORT=3000
APP_ORIGIN=http://localhost:${APP_PORT}
```

```dotenv [.env.development.local]
APP_PORT=3201
```

Read the port from `process.env` in your server configuration. Environment variable values are strings, so convert `APP_PORT` to a number for the listener.

```ts [minahasa.config.ts]
import { defineConfig } from 'minahasa';

export default defineConfig({
  port: Number(process.env['APP_PORT'] ?? '3000'),
});
```

Replace the `GET /` handler in `src/app.ts` to return the resolved origin.

```ts [src/app.ts]
app.get('/', (_request, response) => {
  response.status(200).json({ origin: process.env['APP_ORIGIN'] });
});
```

Start the server from the application root.

```sh
npm run dev
```

In a second terminal, use `curl` to send a request to the server.

```sh
curl http://localhost:3201/
```

The response is `{"origin":"http://localhost:3201"}`. The local file supplies `APP_PORT`, and the reference in `.env` uses that same value. If you set `APP_PORT=3205` in the shell before starting the server, both the listener and the origin use port `3205`.

## Reference other variables

Use `$NAME` or `${NAME}` to reuse another variable. Use `${NAME:-fallback}` when you want a fallback for an unset or empty variable. Escape a dollar sign with `\$` or use single quotes to keep a reference literal.

```dotenv [.env]
APP_LABEL=${LOCAL_APP_LABEL:-Minahasa Dev}
LITERAL_ORIGIN=\$APP_ORIGIN
```

If `LOCAL_APP_LABEL` is unset or empty, `APP_LABEL` becomes `Minahasa Dev`. `LITERAL_ORIGIN` contains the text `$APP_ORIGIN`.

## Share defaults and configure other commands

Copy the contents of `.env` from the example into a committed `.env.example` file. Contributors can then copy `.env.example` to `.env` and adjust the values locally. Use safe defaults or placeholders in `.env.example` and keep files containing secrets out of version control.

`minahasa build` does not load environment files or evaluate the configuration. Supply any variables required by build tools in the process environment. `minahasa generate openapi` does not automatically load environment files; supply its required variables in the process environment. `minahasa start` loads production files as described above.
