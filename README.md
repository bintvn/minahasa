# MinahasaJS

> **Status:** 🚧 **Under Active Development** — APIs are evolving and not yet recommended for production workloads.

A lightweight, **zero-dependency** HTTP server and RESTful API framework for Node.js, built from the ground up in pure TypeScript (ESM).

[![npm version](https://img.shields.io/npm/v/minahasa.svg?style=flat-square)](https://www.npmjs.com/package/minahasa)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0+-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg?style=flat-square)](#)

---

## Why MinahasaJS?

Modern Node.js already ships with rock-solid primitives (`node:http`, `node:http2`, Web Streams, and native `URLPattern`). **MinahasaJS** wraps these native capabilities in a clean, strictly-typed developer experience without pulling in dozens of third-party packages.

- **Zero Dependencies:** Built strictly on native Node.js modules—fast installs, tiny footprint, and zero supply-chain bloat.
- **First-Class TypeScript:** Designed with strict type inference for routes, request parameters, headers, and JSON payloads.
- **Pure ESM:** Native ES Modules targeting modern Node.js runtimes (`>= 24.15.0`).
- **Modular Architecture:** Composable routing and middleware pipeline tailored for scalable RESTful APIs.

---

## Installation

> **Note:** `MinahasaJS` is currently in pre-release (`0.x`). Breaking changes may occur between minor versions while the core API stabilizes.

```bash
npm install minahasa
```

---

## Planned Usage (Preview)

```ts
import Minahasa from 'minahasa';

const app = Minahasa();

app.get('/health', (ctx) => {
  return ctx.json({ status: 'ok', timestamp: Date.now() });
});

app.get('/users/:id', (ctx) => {
  const { id } = ctx.params;
  return ctx.json({ id, name: 'Bintan' });
});

app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});
```

---

## Development Roadmap

- [x] Core HTTP server wrapper & ESM package setup
- [ ] High-performance radix/URLPattern router with typed path parameters
- [ ] Composable async middleware pipeline (`next()`)
- [ ] Built-in JSON & URL-encoded body parsers
- [ ] Structured error handling & HTTP exception helpers
- [ ] Request validation hooks & OpenAPI schema generation
- [ ] Comprehensive test suite & benchmarks

---

## Contributing

Since this project is still in its early architectural phase, major structural changes are underway. Feel free to open an [issue](https://github.com/bintvn/minahasa/issues) to share ideas, report bugs, or discuss API design.

---

## License

MIT © [Bintan](https://github.com/bintvn)
