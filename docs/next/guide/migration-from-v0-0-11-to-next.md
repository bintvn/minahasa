---
description: Adopt defineConfig when upgrading Minahasa from v0.0.11 to the next release.
---

# Migration from v0.0.11 to Next

This guide covers changes available in Next. The target release number will be updated when the release is assigned.

## Adopt `defineConfig()` optionally

Applications exporting a plain configuration object can keep their existing configuration. You can adopt `defineConfig()` to get typed options and callback parameters. Keep your current option values when migrating.

### TypeScript

Before, in `minahasa.config.ts`.

```ts
import type { MinahasaConfig } from 'minahasa';

const config: MinahasaConfig = { port: 3000, trustProxy: true };
export default config;
```

After.

```ts
import { defineConfig } from 'minahasa';

export default defineConfig({ port: 3000, trustProxy: true });
```

### JavaScript ESM

Before, in `minahasa.config.js` for a project with `"type": "module"`.

```js
/** @type {import('minahasa').MinahasaConfig} */
const config = { port: 3000, trustProxy: true };
export default config;
```

After.

```js
import { defineConfig } from 'minahasa';

export default defineConfig({ port: 3000, trustProxy: true });
```

### CommonJS

Before, in `minahasa.config.js` for a CommonJS project.

```js
/** @type {import('minahasa').MinahasaConfig} */
const config = { port: 3000, trustProxy: true };
module.exports = config;
```

After.

```js
const { defineConfig } = require('minahasa');

module.exports = defineConfig({ port: 3000, trustProxy: true });
```

## Preserve callbacks and verify the result

Wrap the whole existing object, including any callbacks. `defineConfig()` returns the original object and keeps callback references intact. It does not validate values at runtime or change the configuration loader.

The production build still embeds plain configuration data. Production CLI callbacks remain unsupported at this stage. See [Server & Host Options](./configuration.md) for the current callback limitations.

After upgrading Minahasa, run your type checks and `minahasa dev`. Verify an existing route on the same port, then stop development and run `minahasa build` followed by `minahasa start`. Confirm the same route responds. For configurations with callbacks, verify them in development and follow the existing production limitations.

No cluster configuration is required for this migration. The commands continue to run in a single process.
