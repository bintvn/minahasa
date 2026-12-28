---
description: Contribute to Minahasa, verify changes locally, and prepare npm releases with versioned documentation.
---

# Contributing & Releases

MinahasaJS is in its early architectural phase, and major structural improvements are actively underway.

## Community & Issues

- **GitHub Issues:** Share ideas, report bugs, or discuss API design at [github.com/bintvn/minahasa/issues](https://github.com/bintvn/minahasa/issues).
- **Discord Server:** Join real-time discussions on the [Minahasa Discord](https://discord.gg/7PNmMxykSF).

## Development Verification

From the repository root, run the local checks:

```sh
npm ci
npm run typecheck
npm run prepublishOnly
npm ci --prefix docs
npm --prefix docs run build
npm pack --dry-run
```

Use `npm --prefix docs run dev` while editing the site and `npm --prefix docs run preview` to inspect the built site. Root `npm run dev` starts the framework's TypeScript watchers; an application package's `npm run dev` starts its Minahasa CLI server.

## npm Release Workflow

This repository uses a manual release workflow. The Latest [changelog](./changelog.md) includes the root changelog. Versioned archive changelogs are static snapshots.

### Start the Next Version

From the repository root, replace `RELEASED_TAG` with the published Git tag and `NEXT_VERSION` with the version you plan to develop.

```sh
npm run docs:rollover '--' --released RELEASED_TAG --next NEXT_VERSION --dry-run
```

Omit `--dry-run` to apply the rollover. The script archives the guide, sidebar, and theme from `RELEASED_TAG`, starts Next from the current Latest guide, sidebar, and theme, and commits the result locally as `docs: prepare NEXT_VERSION development`. Edit the development guide under `docs/next/guide/` and its layout and styles under `docs/next/theme/`. Add release notes under `[Unreleased]` in the root changelog.

### Publishing Steps

1. Preview the release changes with `npm run release:prepare '--' NEXT_VERSION --dry-run`. Omit `--dry-run` to update the manifest and lockfile, move the release notes into a dated changelog entry, and promote the Next guide, sidebar, and theme to Latest.
2. Run the checks above, create the tarball with `npm pack`, and install it in a separate consumer project. Verify the package exports and CLI there.
3. Commit the release changes and verify that the release commit's `package.json` has the intended version. Create the matching Git tag on that commit and check it with `git show TAG:package.json` before pushing the commit and tag. Publish the tested tarball to npm, verify the registry version, and use the version's changelog entry as the GitHub release notes. If a local tag disagrees with the published tag, verify the remote tag and refresh the local tag before starting the next version.

## License

MIT © [Bintan](https://bintvn.com)
