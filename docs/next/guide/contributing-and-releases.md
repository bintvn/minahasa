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

### Publishing Steps

1. Update the root manifest and lockfile with `npm version <version> --no-git-tag-version`. Update the changelog and documentation.
2. Run the checks above, create the tarball with `npm pack`, and install it in a separate consumer project. Verify the package exports and CLI there.
3. Publish the tested tarball to npm and verify the registry version. Push the matching Git tag and use the version's changelog entry as the GitHub release notes.

## License

MIT © [Bintan](https://bintvn.com)
