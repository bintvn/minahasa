---
description: Move HTTP, HTTPS, and WebSocket reverse proxies to the @minahasa.js/http-proxy middleware in Minahasa.js v0.0.10.
---

# Migration from v0.0.9 to v0.0.10

Minahasa.js v0.0.10 moves the reverse proxy to `@minahasa.js/http-proxy`. If your application uses the built-in proxy, upgrade Minahasa and install the middleware package in the same deployment.

```sh
npm install minahasa@0.0.10 @minahasa.js/http-proxy
```

## Replace `.proxy()` with `.use()`

In v0.0.9, both `VirtualHost` and `Router` registered forwarding rules with `.proxy()`.

```ts
import { defineApp, VirtualHost } from 'minahasa';

const localhost = new VirtualHost({ default: true });

localhost.proxy('/api', 'http://127.0.0.1:4100', { stripPrefix: true, ws: true });

export default defineApp({ vhosts: { localhost } });
```

In v0.0.10, import `proxy()` from the plugin and mount it with `.use()` on the same virtual host or router.

```ts
import { proxy } from '@minahasa.js/http-proxy';
import { defineApp, VirtualHost } from 'minahasa';

const localhost = new VirtualHost({ default: true });

localhost.use('/api', proxy('http://127.0.0.1:4100', { stripPrefix: true, ws: true }));

export default defineApp({ vhosts: { localhost } });
```

The example sends HTTP requests and WebSocket upgrades for `/api/chat?room=main` to `/chat?room=main` on the upstream. Keep `ws: true` on mounts that forward WebSocket upgrades. Register authentication and other middleware in the same order as before.

If you already use `.use(path, proxy(target, options))`, update the import source for `proxy` and `ProxyOptions` to `@minahasa.js/http-proxy`. Keep your existing options. See the [HTTP Proxy plugin](./plugins/http-proxy.md) for examples with nested routers, filters, and shared upstream agents.
