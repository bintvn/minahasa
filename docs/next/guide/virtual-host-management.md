---
description: Configure virtual hosts and manage when they start, stop, and receive requests.
---

# Virtual Host Management

A `VirtualHost` groups routes and middleware for one or more hostnames. Export hosts from your CLI entry point, with exactly one default host:

```ts [src/minahasa.ts]
import { VirtualHost } from 'minahasa';

const localhost = new VirtualHost({ default: true });
const api = new VirtualHost({ host: ['api.example.test', 'api.internal.test'] });
const tenants = new VirtualHost({ host: '*.example.test' });
const unknown = new VirtualHost({ host: '*' });

localhost.get('/', (_request, response) => response.json({ host: 'localhost' }));
api.get('/', (_request, response) => response.json({ host: 'api' }));
tenants.get('/', (_request, response) => response.json({ host: 'tenant' }));
unknown.get('/', (_request, response) => response.status(502).json({ error: 'Unknown host' }));

export default { localhost, api, tenants, unknown };
```

`host.hosts` lists normalized aliases, `host.isDefault` identifies the fallback, and `host.id` identifies the host. Default hosts also receive `localhost` and `127.0.0.1` aliases. Bind addresses are not automatically aliases.

Host resolution prefers exact names, then wildcard suffixes such as `*.example.test`, then `*`, then the default host. Within each category the first registered match wins. `host.matchesHost(name)` reports `exact`, `wildcard`, `catchall`, or `null` for that host; default fallback is selected by the manager after matching.

## Starting and stopping a host

`host.isRunning` reports its state. Use `host.stop()` to stop a host temporarily and `host.start()` to resume it. A stopped host returns HTTP 503. `autoStart: false` creates a stopped host.

To add or remove a host while using `minahasa dev`, update the entry point export. The watcher reloads the host collection on the same listener after a successful change. A failed reload leaves the previous collection in place. See [minahasa dev](./minahasa-dev.md).

See [Virtual Hosts & Routing](./virtual-hosts-and-routing.md) for router mounts and route matching.

Minahasa indexes exact aliases and wildcard suffixes and stores the first catch-all and default host. When several wildcards match, the first registered host wins. Changes to `host.hosts` refresh the index before the next lookup.
