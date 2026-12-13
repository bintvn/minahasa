# minahasa dev

Start a development server and reload its virtual hosts when source files change.

::: info Unreleased
Use a Minahasa build that includes this command. See the [Unreleased changelog](./changelog.md#unreleased).
:::

## Set up the entry point

Run the command from the application root. Create `src/minahasa.ts` for a TypeScript project or `app/minahasa.js` for a JavaScript project. If both files exist, the CLI uses `app/minahasa.js`.

Export your `VirtualHost` instances as a default object or as named exports. The CLI starts the HTTP listener.

```ts
// src/minahasa.ts
import { VirtualHost } from 'minahasa';

const host = new VirtualHost({ default: true });

host.get('/health', (_request, response) => {
  response.json({ ok: true });
});

export default { host };
```

## Run the server

Add the `dev` script to `package.json`. The TypeScript example uses ES modules.

```json
{
  "type": "module",
  "scripts": {
    "dev": "minahasa dev"
  }
}
```

```sh
npm run dev
```

The server listens on `localhost:3000` by default. In another terminal, request the example route.

```sh
curl http://localhost:3000/health
```

Save a source file under the entry point's directory to reload the virtual hosts on the same listener.

## Options

- `-h, --host <string>` sets the listening host. Default is `localhost`.
- `-p, --port <number>` sets the listening port. Default is `3000`.
- `--help` shows command help.

```sh
npm run dev -- --host 127.0.0.1 --port 3001
npm run dev -- --help
```

Use [minahasa build](./minahasa-build.md) to compile TypeScript with the project's `tsconfig.json`.
