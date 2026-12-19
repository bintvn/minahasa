---
description: Upgrade Minahasa from v0.0.12 to v0.0.13 and migrate virtual hosts to the plugin.
---

# Migration from v0.0.12 to v0.0.13

This guide covers the v0.0.13 API. For the earlier upgrade, see [Migration from v0.0.11 to v0.0.12](/v0.0.12/guide/migration-from-v0-0-11-to-v0-0-12.md).

## Upgrade checklist

- Replace the default server-class import with the named `Minahasa` export. The default export is now an application factory.
- Install `@minahasa.js/virtual-host` if you use virtual hosts, and move host and manager imports and types to that package.
- For a single application, consider removing the host and exporting `defineApp({ app })` instead. Check hostname aliases, default-host behavior, response headers, and observability before doing so.
- Rebuild and verify routes, lifecycle hooks, generated specifications, and deployment dependencies. Check companion plugin peer dependencies before upgrading.

## Install compatible versions

Run the commands once the exact versions are available in the npm registry. Install only the plugins your application uses.

```sh
# Core only
npm install --strict-peer-deps --save-exact minahasa@0.0.13

# Core with virtual hosts
npm install --strict-peer-deps --save-exact minahasa@0.0.13 "@minahasa.js/virtual-host@0.0.0"

# Core with all companion plugins and their transports
npm install --strict-peer-deps --save-exact minahasa@0.0.13 "@minahasa.js/virtual-host@0.0.0" "@minahasa.js/http-proxy@0.0.1" "@minahasa.js/ws@0.0.1" "@minahasa.js/socket.io@0.0.1" ws@8.23.3 socket.io@4.8.4 engine.io@6.6.13
```

The existing `^0.0.12` range does not select core 0.0.13. Update the core and plugins together. HTTP proxy 0.0.1 accepts core 0.0.11 or 0.0.13. WS and Socket.IO 0.0.1 accept core 0.0.12 or 0.0.13. Virtual Host 0.0.0 requires core 0.0.13. See [Repository Examples](./examples.md#installation-from-package-archives) for a package archive install.

## Server imports

Before, the default export was the server class:

```ts
import Minahasa, { VHostManager } from 'minahasa';
const manager = new VHostManager();
const server = new Minahasa({ port: 3000 }, manager);
```

After, import the class by name. This standalone server accepts routes directly when no manager is supplied:

```ts
import { Minahasa } from 'minahasa';
const server = new Minahasa({ port: 3000 });
server.get('/', (_request, response) => response.json({ message: 'Hello World' }));
await server.listen();
```

For CommonJS, replace `require('minahasa').default` as a constructor with `const { Minahasa } = require('minahasa')`. The new `require('minahasa').default` is the application factory, just like the ESM default import. Calling either default factory with `new` throws a `TypeError`; use the named `Minahasa` class to construct a server.

## CLI with one application

Previously a single host could hold the routes:

```ts
import { defineApp, VirtualHost } from 'minahasa';
const localhost = new VirtualHost({ host: 'localhost', default: true, openapi: true });
localhost.get('/', (_request, response) => response.json({ message: 'Hello World' }));
export default defineApp({ vhosts: { localhost } });
```

After, a single application needs only `minahasa`. The CLI owns the listener:

```ts
import minahasa, { defineApp } from 'minahasa';
const app = minahasa({ openapi: true });
app.get('/', (_request, response) => response.json({ message: 'Hello World' }));
export default defineApp({ app });
```

The factory returns an `Application` and does not open a listener. Use `ApplicationOptions` for its options. In CommonJS use `const minahasa = require('minahasa').default` and obtain `defineApp` from the same package.

## CLI with virtual hosts

Install `@minahasa.js/virtual-host` alongside a compatible `minahasa` version. Replace the former core import of `VirtualHost` with the plugin import; the CLI entry retains `defineApp({ vhosts })`:

```ts
import { defineApp } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';
const localhost = new VirtualHost({ host: 'localhost', default: true });
const api = new VirtualHost({ host: 'api.example.com' });
localhost.get('/', (_request, response) => response.json({ message: 'Hello World' }));
api.get('/', (_request, response) => response.json({ message: 'Hello API' }));
export default defineApp({ vhosts: { localhost, api } });
```

Legacy direct maps of virtual hosts remain supported, including maps with host keys named `app` or `vhosts`. For new entries, use the explicit `defineApp({ vhosts })` form shown above.

## Standalone with virtual hosts

Previously `VHostManager` and `VirtualHost` were imported from `minahasa`. Import them from the plugin and use the named server class:

```ts
import { Minahasa } from 'minahasa';
import { VirtualHost, VHostManager } from '@minahasa.js/virtual-host';
const localhost = new VirtualHost({ host: 'localhost', default: true });
localhost.get('/', (_request, response) => response.json({ message: 'Hello World' }));
const manager = new VHostManager();
manager.add(localhost);
const server = new Minahasa({ port: 3000 }, manager);
await server.listen();
```

In CommonJS, use `require('@minahasa.js/virtual-host')` for the host and manager. TypeScript consumers also import `VHostOptions` and `VHostManagerOptions` from the plugin. `VirtualHostRouterManager` is no longer exported; `app.router` remains available. See [Virtual Host Management](./virtual-host-management.md).

## Migration verification coverage

The migration was verified locally on Windows with candidate archives, using TypeScript, ESM, and CommonJS examples across CLI and standalone applications with and without virtual hosts. The candidate core and all four plugins also passed a strict installation together. This verification covered local archives. Check the exact versions in your registry and test your configuration, routes, hooks, specifications, and deployment before upgrading.

For historical v0.0.11 to v0.0.12 cluster checks and the Windows runtime note, see [Cluster Integration & Performance](./cluster-performance.md#integration-coverage).
