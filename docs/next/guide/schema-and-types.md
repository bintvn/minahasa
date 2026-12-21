---
description: Define Standard Schema validators and infer TypeScript types for route inputs and responses.
---

# Schema & TypeScript

Minahasa uses Standard Schema v1 providers to validate route input and output. Keep schemas, controllers, and router registration in separate modules as the [advanced example](https://github.com/bintvn/minahasa/tree/main/example/advanced/src/modules/user) does.

```ts [user.schema.ts]
import { z } from 'zod';
export const createUserSchema = z.object({ name: z.string().min(1) });
```

```ts [user.controller.ts]
import { defineRoute } from 'minahasa';
import { createUserSchema } from './user.schema.js';

export const createUser = defineRoute({
  schema: { body: createUserSchema },
  handler(request, response) {
    response.status(201).json({ name: request.validated.body.name });
  },
});
```

```ts [user.router.ts]
import { Router } from 'minahasa';
import { createUser } from './user.controller.js';

const users = new Router();
users.post('/users', createUser);
export default users;
```

Install `zod` for the schema and use the dependencies in [Virtual Host Management](./virtual-host-management.md). Place the three files together under `src/` and mount the router in a separate entry point.

```ts [src/minahasa.ts]
import { defineApp } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';
import users from './user.router.js';

const localhost = new VirtualHost({ default: true });
localhost.router.add(users);
export default defineApp({ vhosts: { localhost } });
```

Run with the [Getting Started](./getting-started.md) configuration and scripts. `defineRoute()` preserves inference when route options are defined before registration.

The named `Application` export supports the same schema-backed routes and router mounts as `VirtualHost`. Its named TypeScript type, `ApplicationOptions`, covers `openapi`, `asyncapi`, and `xPoweredBy`. `VHostOptions` includes these application options along with host-specific settings.

## Schema utilities

`Schema.canValidate(value)` tests for a Standard Schema validator. `Schema.canConvert(value)` tests for both JSON Schema converters; pass `'input'` or `'output'` to test a specific direction. `await Schema.validate(schema, value)` returns a value or issues. `Schema.toJSONSchema(schema, direction, target)` converts using the requested Standard JSON Schema target; `target` defaults to `draft-2020-12` and can be set to `draft-07` when needed. The method throws if the converter is unavailable. Input describes wire values; output describes validated values.

`StandardSchemaV1` describes validation, while `StandardJSONSchemaV1` describes conversion. `InferInput` and `InferOutput` extract provider types. Type annotations alone do not validate runtime data.

## Route types

`RouteSchema` describes input and status-specific response schemas. `RouteOptions`, `SchemaRouteOptions`, and `SchemalessRouteOptions` describe registration options. `RouteHandler`, `ValidatedRequest`, and `ValidatedResponse` expose inferred handler types. `RouteDescriptor` describes a registered route for documentation. See [Validation & OpenAPI](./validation-and-openapi.md) for request validation and conversion.
