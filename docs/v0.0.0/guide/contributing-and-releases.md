# Contributing & Releases

MinahasaJS is in its early architectural phase, and major structural improvements are actively underway.

## Community & Issues

- **GitHub Issues:** Share ideas, report bugs, or discuss API design at [github.com/bintvn/minahasa/issues](https://github.com/bintvn/minahasa/issues).
- **Discord Server:** Join real-time discussions on the [Minahasa Discord](https://discord.gg/7PNmMxykSF).

## Development Verification

After installing development dependencies in the repository root, run the type-checker and package verification scripts before submitting changes:

```bash
npm run typecheck
npm run prepublishOnly
```

## npm Release Workflow

This archive describes a historical package. The current checkout has no `.github/workflows/release.yml`; verify the publication process in the [current contribution guide](/guide/contributing-and-releases#npm-release-workflow).

### Publishing Steps

Follow the current release process only after verifying permissions and the package being published.

## License

MIT © [Bintan](https://bintvn.com)
