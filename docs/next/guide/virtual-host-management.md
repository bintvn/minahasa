---
description: Configure virtual hosts and manage when they start, stop, and receive requests.
---

# Virtual Host Management

A `VirtualHost` groups routes and middleware for one or more hostnames. Plugin `0.0.1` supports Minahasa `^0.0.13 || 0.0.14`. Once both versions are on npm, install them together. For local archives, see [Repository Examples](./examples.md#installation-from-package-archives).

```sh
npm install --strict-peer-deps --save-exact minahasa@0.0.14 "@minahasa.js/virtual-host@0.0.1"
```

In a standalone server, register hosts with a `VHostManager` and pass it to `Minahasa`:

```ts
import { Minahasa } from 'minahasa';
import { VirtualHost, VHostManager } from '@minahasa.js/virtual-host';

const localhost = new VirtualHost({ default: true });
const api = new VirtualHost({ host: ['api.example.test', 'api.internal.test'] });
const tenants = new VirtualHost({ host: '*.example.test' });
const unknown = new VirtualHost({ host: '*' });

localhost.get('/', (_request, response) => response.json({ host: 'localhost' }));
api.get('/', (_request, response) => response.json({ host: 'api' }));
tenants.get('/', (_request, response) => response.json({ host: 'tenant' }));
unknown.get('/', (_request, response) => response.status(502).json({ error: 'Unknown host' }));

const manager = new VHostManager();
manager.add(localhost);
manager.add(api);
manager.add(tenants);
manager.add(unknown);

const server = new Minahasa({ port: 3000 }, manager);
await server.listen();
```

The manager requires exactly one default host when the server starts. `host.hosts` lists aliases, `host.isDefault` identifies the fallback, and `host.id` identifies the host. Configured aliases are trimmed, lowercased, and deduplicated. Default hosts also receive `localhost` and `127.0.0.1` aliases. Bind addresses are not automatically aliases.

Host resolution prefers exact names, then wildcard suffixes such as `*.example.test`, then `*`, then the default host. Within each category the first registered match wins. A wildcard for subdomains does not match the parent domain itself. `host.matchesHost(name)` reports `exact`, `wildcard`, `catchall`, or `null` for that host; default fallback is selected by the manager after matching.

## Starting and stopping a host

`host.isRunning` reports its state. Use `host.stop()` to stop a host temporarily and `host.start()` to resume it. A selected stopped host returns HTTP 503. `autoStart: false` creates a stopped host.

Use `manager.add(host)` or `manager.create(options)` to register a host, and `manager.delete(host)` to remove it. `delete()` also accepts a hostname or host ID. `manager.list()` lists registered hosts, while `manager.get(name)` and `manager.resolve(name)` look up a host. Changes to `host.hosts` affect subsequent lookups. `manager.clear()` removes all hosts; requests then receive HTTP 404 because no host matches.

See [Virtual Hosts & Routing](./virtual-hosts-and-routing.md) for router mounts and route matching.
