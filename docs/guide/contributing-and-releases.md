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
npm run format:check
npm run build
npm run prepublishOnly
npm pack --dry-run
npm ci --prefix docs
npm --prefix docs run build
```

Use `npm --prefix docs run dev` while editing the site and `npm --prefix docs run preview` to inspect the built site. Root `npm run dev` starts the framework's TypeScript watchers; an application package's `npm run dev` starts its Minahasa CLI server.

## npm Release Workflow

The current checkout has no `.github/workflows/release.yml`. Verify the actual publication mechanism and permissions before preparing a release. The Latest [changelog](./changelog.md) includes the root changelog. Versioned archive changelogs are static snapshots.

### Publishing Steps

After release work is explicitly authorized, update package versions and changelog, run the checks above, inspect the package, and verify the available publishing process. Preparing v0.0.6 documentation does not publish a package or create a tag.

## License

MIT © [Bintan](https://bintvn.com)
