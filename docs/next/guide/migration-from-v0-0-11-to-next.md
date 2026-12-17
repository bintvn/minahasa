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

Wrap the whole existing object, including any callbacks. `defineConfig()` returns the original object and keeps callback references intact. The helper does not validate values at runtime.

Production builds now preserve callbacks in a separate configuration module. See [Server & Host Options](./configuration.md) for supported options.

After upgrading Minahasa, run your type checks and `minahasa dev`. Verify an existing route on the same port, then stop development and run `minahasa build` followed by `minahasa start`. Confirm the same route responds. For configurations with callbacks, verify them in both development and production.

No cluster configuration is required for this migration. The commands continue to run in a single process.

## Rebuild production artifacts

Rebuilding is required to adopt the separate configuration module. Run `minahasa build` and deploy the entire `.minahasa/` directory with your runtime dependencies.

Previously, configuration values were embedded in `.minahasa/minahasa.server.js`. The build now emits `.minahasa/minahasa.config.js` alongside the application and launcher. The launcher remains available at this stage, and `minahasa start` still runs it.

If deployment scripts copy individual files, add `minahasa.config.js` to the files they deploy. Rename an application source file that would emit either reserved root filename, `minahasa.config.js` or `minahasa.server.js`.

Environment reads in configuration now run at server startup. For example, `port: Number(process.env['APP_PORT'] ?? '3000')` reads the production value when you start the server. Supply production environment values at runtime, and verify the listening port after deployment. Configuration is no longer executed during the build. Invalid configuration exports are rejected at startup.

Static local configuration imports are bundled, while package imports remain runtime dependencies. Check filesystem paths and computed imports that depend on the source file location, as these must work from the compiled configuration's location. See [minahasa build](./minahasa-build.md) for deployment requirements.
