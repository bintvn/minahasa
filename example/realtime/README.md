# Realtime example

Build Minahasa and the sibling `@minahasa.js/ws`, `@minahasa.js/socket.io`, and `@minahasa.js/http-proxy` packages first. From this directory run `npm install`, then `npm run dev -- --host 127.0.0.1 --port 3004`.

Both `one.test` and `two.test` mount the shared router at `/v1`. Each host has its own WebSocket server and Socket.IO room state. `one-alias.test` uses the same instances as `one.test`. Requests without a matching hostname use the default host, `one.test`.

- Connect a WebSocket client to `ws://127.0.0.1:3004/v1/echo/demo` and send `{"text":"hello"}`.
- Connect a Socket.IO client to `http://127.0.0.1:3004/chat` with `{ path: '/v1/socket.io' }`. Send `chat:send` with `{ text: 'hello' }` and listen for `chat:received`.
- Use `curl -H "Host: two.test" http://127.0.0.1:3004/asyncapi.json` to read the second host's message contracts. Use `/openapi.json` for its HTTP transport.
- Run `npm run build`, then `npm run generate:openapi` and `npm run generate:asyncapi` to export one document of each format per enabled host.
- Start a Vite app on port 5173 to use the optional frontend fallback and its WebSocket HMR. Local realtime mounts are registered before the proxy.

Use `npm run build` followed by `npm start -- --host 127.0.0.1 --port 3004` to try the compiled application. For standalone HTTP, WebSocket, and Socket.IO entry points, see the [Realtime guide](../../docs/next/guide/realtime.md).
