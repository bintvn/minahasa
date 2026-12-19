---
description: Handle errors and unmatched routes with per-host error and not-found handlers.
---

# Error Handling

Install the dependencies in [Virtual Host Management](./virtual-host-management.md) before running this example. Register error and not-found handlers on each exported virtual host. Throw an error or call `next(error)` to reach `onError()`; use `onNotFound()` to customize unmatched routes.

```ts
import { Router } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';

const host = new VirtualHost({ default: true });
const router = new Router();
router.get('/example', () => {
  throw new Error('Example failure');
});
host.onError((error, _request, response) => {
  console.error(error);
  response.status(500).json({ error: 'Internal Server Error' });
});
host.onNotFound((request, response) => {
  response.status(404).json({ error: 'Route not found', path: request.path });
});
host.router.add(router);
export default { host };
```

If a handler leaves the response open, the framework continues to its fallback. If an error occurs after headers are sent, the response cannot safely be replaced with a new JSON error; the connection may be closed. Avoid importing internal error classes from the package.

| Condition                              | Status |
| -------------------------------------- | ------ |
| Unmatched route, host, or missing file | 404    |
| Invalid input                          | 400    |
| Body too large                         | 413    |
| Unsupported media type                 | 415    |
| Disabled router or stopped host        | 503    |
| Unhandled exception                    | 500    |

Without a custom handler, an unmatched route on localhost returns:

```json
{ "error": "Route not found", "code": "ROUTE_NOT_FOUND", "path": "/missing", "host": "localhost" }
```
