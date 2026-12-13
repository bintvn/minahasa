# Migration from v0.0.5

This guide describes v0.0.6 (Unreleased). Review the [changelog](./changelog.md) before upgrading.

1. Move handlers into `Router` modules. Create each `VirtualHost`, register middleware and error handlers, and mount its routers.
2. Replace `app.vhost.create()` with `new VirtualHost()` and export an object containing the hosts from `src/minahasa.ts` or `app/minahasa.js`. Exactly one exported host must have `default: true`. See [Getting Started](./getting-started.md#minimal-setup).
3. Remove listener creation and `listen()` from the CLI application entry point. Set the bind host and port through `minahasa dev --host ... --port ...`; other server options are not exposed by this command.
4. Build TypeScript before `npx minahasa generate openapi`. The generator detects the compiled host entry point and no longer accepts the old application-module argument. Remove `docsEndpoint`; host your own viewer and point it at the selected OpenAPI JSON endpoint.

The underlying server constructor and `listen()` signatures changed, and the previous public `app.vhost` property is no longer available. The development CLI is not a production start command. See [Server & Host Options](./configuration.md) and [OpenAPI CLI](./openapi-cli.md).
