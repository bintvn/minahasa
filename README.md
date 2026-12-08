# MinahasaJS

> **Status:** 🚧 **Under Active Development** — APIs are evolving and not yet recommended for production workloads.

A lightweight, **zero-dependency** HTTP server and RESTful API framework for Node.js, built from the ground up in pure TypeScript (ESM).

[![npm version](https://img.shields.io/npm/v/minahasa.svg?style=flat-square)](https://www.npmjs.com/package/minahasa)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0+-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg?style=flat-square)](#)

---

## Why MinahasaJS?

Modern Node.js already ships with rock-solid primitives (`node:http`, Web Streams, and native `URLPattern`). **MinahasaJS** wraps these native capabilities in a clean, strictly-typed developer experience without pulling in dozens of third-party packages.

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

## Minimal Setup

See `examples/server.minimal.js`

```ts
import Minahasa, { cors, helmet, Router } from 'minahasa';
import { posts } from './post.js';
import { NotFoundError } from './errors.js';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
  // trust nginx/cloudflare proxy
  trustProxy: true,
});

server.get('/', (request, response) => {
  response.json({ success: true, message: 'Welcome to MinahasaJS!' });
});

server.get('/posts', (request, response) => {
  response.json({ success: true, data: posts });
});

server.get('/posts/:id', (request, response) => {
  const id = request.params.id;
  const data = posts.find((post) => post.id === id);

  if (!data) throw new NotFoundError(`Post with ID ${id} is not found!`);

  response.json({ success: true, data });
});

server.onError((error, request, response) => {
  if (error instanceof NotFoundError) {
    response.status(error.statusCode).json({
      success: false,
      error: error.message,
      code: error.code,
    });

    return;
  }

  console.error(error);

  response
    .status(500)
    .json({ success: false, error: 'Error! Please check console!', code: 'INTERNAL_SERVER_ERROR' });
});

server.onNotFound((request, response) => {
  response.json({
    success: false,
    error: 'Route not found!',
    code: 'ROUTE_NOT_FOUND',
    path: request.path,
  });
});

await server.listen();
```

---

## Contributing

Since this project is still in its early architectural phase, major structural changes are underway. Feel free to open an [issue](https://github.com/bintvn/minahasa/issues) to share ideas, report bugs, or discuss API design, or join my [Discrod Server](https://discord.gg/7PNmMxykSF).

---

## License

MIT © [Bintan](https://bintvn.com)
