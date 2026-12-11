# OpenAPI CLI

Run `minahasa generate openapi` to write one JSON document for each active virtual host with [OpenAPI enabled](./validation-and-openapi.md). The CLI imports your application module and uses the routes registered on each host.

## Setup and generation

Default-export the configured Minahasa instance from a setup module. Put `listen()` in a separate entry point so importing the setup can run as a build step.

```ts
// src/app.ts
import Minahasa from 'minahasa';

const app = new Minahasa();
const host = app.vhost.create({ default: true, openapi: true });

host.get('/health', (_request, response) => {
  response.json({ ok: true });
});

export default app;
```

```ts
// src/server.ts
import app from './app.js';

await app.listen();
```

Compile the project and pass the compiled setup module to the CLI.

```sh
npx minahasa generate openapi ./dist/app.js
```

The entry point must end in `.js`. Use a default export in ESM or an equivalent CommonJS export of the configured instance.

## Output

With the setup above, the command writes `openapi/default.json` next to `dist/`. For an entry outside a `dist/` directory, the output goes in `openapi/` under the current working directory.

| Virtual host                              | Output file                     |
| ----------------------------------------- | ------------------------------- |
| Default host without an explicit hostname | `default.json`                  |
| Default host with an explicit hostname    | `default-<first-hostname>.json` |
| Named host                                | `host-<first-hostname>.json`    |

Aliases on one virtual host share its document. Hostnames are encoded for filenames, and a numeric suffix distinguishes names that resolve to the same file stem.

## Troubleshooting

| Message                                             | Check                                                                                     |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Build the project first                             | Point to the compiled `.js` file.                                                         |
| Entry point must default-export a Minahasa instance | Export the instance after creating its hosts and routes.                                  |
| No running virtual host has OpenAPI enabled         | Create a host with `openapi: true` or an OpenAPI options object and keep the host active. |

Run `npx minahasa generate openapi --help` for the command reference. To serve the generated contract in a browser, see [API Reference Viewer Integration](./validation-and-openapi.md#api-reference-viewer-integration).
