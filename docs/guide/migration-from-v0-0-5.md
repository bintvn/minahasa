---
description: Migrate a Minahasa v0.0.5 application to v0.0.6, including virtual hosts, CLI commands, and OpenAPI configuration.
---

# Migration from v0.0.5

Review the [changelog](./changelog.md) before upgrading to v0.0.6.

1. Move handlers into `Router` modules. Create each `VirtualHost`, register middleware and error handlers, and mount its routers.
2. Replace `app.vhost.create()` with `new VirtualHost()` and export an object containing the hosts from `src/minahasa.ts` or `app/minahasa.js`. Exactly one exported host must have `default: true`. See [Getting Started](./getting-started.md#minimal-setup).
3. Remove listener creation and `listen()` from the CLI application entry point. Rename `MinahasaOptions` to `MinahasaConfig` and put server options in `minahasa.config.ts` or `minahasa.config.js`. Run `minahasa dev` for development and `minahasa build` followed by `minahasa start` for production.
4. Build TypeScript before `npx minahasa generate openapi`. The generator detects the compiled host entry point and no longer accepts the old application-module argument. Remove `docsEndpoint`; host your own viewer and point it at the selected OpenAPI JSON endpoint.

If you manage the listener yourself, pass the server configuration and a `VHostManager` to `new Minahasa(config, manager)`, then call `app.listen()` without arguments. See [Server & Host Options](./configuration.md) and [OpenAPI CLI](./openapi-cli.md).
