# OpenAPI CLI

Run `minahasa generate openapi` to write one JSON document for each active virtual host with [OpenAPI enabled](./validation-and-openapi.md). The CLI imports your application module and uses the routes registered on each host.

## Setup and generation

Export the configured virtual hosts from the entry point shown in [Getting Started](./getting-started.md#minimal-setup). For TypeScript, build first. Run the generator from the application root:

```sh
npx minahasa build
npx minahasa generate openapi
```

The CLI detects `dist/minahasa.js` or `app/minahasa.js`; the latter takes precedence when both exist. It loads the exported hosts without starting a listener.

## Output

With the minimal example, the command writes `openapi/default-localhost.json` next to `dist/`. For an entry outside a `dist/` directory, the output goes in `openapi/` under the current working directory.

| Virtual host                              | Output file                     |
| ----------------------------------------- | ------------------------------- |
| Default host without an explicit hostname | `default.json`                  |
| Default host with an explicit hostname    | `default-<first-hostname>.json` |
| Named host                                | `host-<first-hostname>.json`    |

The advanced example uses an unnamed default host and writes `default.json`. Aliases on one virtual host share its document. Hostnames are encoded for filenames, and a numeric suffix distinguishes names that resolve to the same file stem.

## Troubleshooting

| Problem                                     | Check                                                      |
| ------------------------------------------- | ---------------------------------------------------------- |
| Entry point not found                       | Build the TypeScript project or provide `app/minahasa.js`. |
| Entry point exports no hosts                | Export an object containing configured virtual hosts.      |
| No running virtual host has OpenAPI enabled | Enable OpenAPI on an active host.                          |

Filename collisions receive `~2`, `~3`, and subsequent suffixes.

Run `npx minahasa generate openapi --help` for the command reference. To serve the generated contract in a browser, see [API Reference Viewer Integration](./validation-and-openapi.md#api-reference-viewer-integration).
