---
description: Generate OpenAPI JSON for enabled virtual hosts from the CLI and troubleshoot document generation.
---

# OpenAPI CLI

CLI commands require the separately installed `@minahasa.js/cli`. See [installation and migration](./migration-from-v0-0-13-to-v0-0-14.md).

Run `minahasa generate openapi` to write a JSON document for an active application or each active virtual host with [OpenAPI enabled](./validation-and-openapi.md). The CLI imports your application module and uses its registered routes.

## Setup and generation

Export a single application or configured virtual hosts as described in [the development entry point](./minahasa-dev.md#set-up-the-entry-point). For TypeScript, build first. Run the generator from the application root:

```sh
npx minahasa build
npx minahasa generate openapi
```

The CLI detects `.minahasa/minahasa.js` or `app/minahasa.js`. If both exist, it uses `app/minahasa.js`. It runs application startup and shutdown hooks without starting a listener; process hooks do not run.

## Output

With OpenAPI enabled on a single application, the command writes `openapi/default.json` under the application root. The initializer templates do not enable OpenAPI by default.

| Virtual host                              | Output file                     |
| ----------------------------------------- | ------------------------------- |
| Single application                        | `default.json`                  |
| Default host without an explicit hostname | `default.json`                  |
| Default host with an explicit hostname    | `default-<first-hostname>.json` |
| Named host                                | `host-<first-hostname>.json`    |

The advanced example uses an unnamed default host and writes `default.json`. Aliases on one virtual host share its document. Hostnames are encoded for filenames, and a numeric suffix distinguishes names that resolve to the same file stem.

When AsyncAPI is enabled on the same application or host, realtime operations can include an `x-asyncapi` link to the endpoint and a companion file under `../asyncapi/` in the CLI-generated OpenAPI document. The file link is added to the CLI copy, not the served document. Run `npx minahasa generate asyncapi` separately to write that file. See the [realtime guide](./realtime.md#openapi-and-asyncapi).

## Troubleshooting

| Problem                                                   | Check                                                                                                                                         |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry point not found                                     | Build the TypeScript project or provide `app/minahasa.js`.                                                                                    |
| Entry point exports no application or hosts               | Export a definition containing an application or configured virtual hosts.                                                                    |
| No active application has OpenAPI enabled                 | Enable OpenAPI on the application or an active host.                                                                                          |
| Invalid metadata or parameter style                       | Correct the field named in the error. See [Metadata Validation](./validation-and-openapi.md#metadata-validation).                             |
| An earlier templated route can intercept a concrete route | Register the concrete route or mount its router first. See [Route order and OpenAPI](./virtual-hosts-and-routing.md#route-order-and-openapi). |

If generation fails validation, the CLI exits before writing any OpenAPI documents.

Filename collisions receive `~2`, `~3`, and subsequent suffixes.

Run `npx minahasa generate openapi --help` for the command reference. To serve the generated contract in a browser, see [API Reference Viewer Integration](./validation-and-openapi.md#api-reference-viewer-integration).
