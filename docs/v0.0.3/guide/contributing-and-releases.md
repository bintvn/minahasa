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

Releases are automated via `.github/workflows/release.yml`:

1. **Tarball & Integrity Check:** The workflow builds a single package tarball and verifies its SHA-256 checksum prior to installation tests.
2. **Cross-Platform Matrix:** JavaScript and TypeScript consumer suites test both **ESM** and **CommonJS** usage on **Linux** and **Windows**.
3. **Artifacts:** The workflow uploads the tarball, SHA-256 checksum, test logs, and npm advisory reports as workflow run artifacts.

### Publishing Steps

1. Update `package.json`, `package-lock.json`, and `CHANGELOG.md` in the repository root. The [Changelog page](./changelog.md) renders the root changelog directly.
2. Run the release workflow on a pull request or `main` to verify the candidate build.
3. Push the matching `v<version>` Git tag. Once the matrix passes, the workflow publishes the verified tarball using [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/).

## License

MIT © [Bintan](https://bintvn.com)
