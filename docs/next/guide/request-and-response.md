---
description: Read request parameters, query values, and bodies, and send JSON, text, or file responses.
---

# Request & Response

Minahasa extends Node.js `IncomingMessage` and `ServerResponse` with helpers for route parameters, body parsing, and common response formats. Node.js methods such as `setHeader()`, `write()`, and `end()` are available in a route handler.

## Request data

| Property                | Value                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `request.params`        | Decoded values from named path segments such as `/:id`.                                                                              |
| `request.query`         | A string for a single value and a string array for repeated keys.                                                                    |
| `request.headers`       | Node.js headers keyed by lowercase name.                                                                                             |
| `request.path`          | The pathname without the query string.                                                                                               |
| `request.host`          | The normalized hostname used to select a virtual host.                                                                               |
| `request.ip`            | The peer address, or the resolved client address when a [trusted proxy](./production-and-operations.md#trusted-proxies) supplies it. |
| `request.isDefaultHost` | Whether the selected host is the default host.                                                                                       |
| `request.id`            | The generated request ID, also sent as `X-Request-Id`.                                                                               |

```ts
host.get('/search', (request, response) => {
  const tag = request.query.tag;
  const tags = tag === undefined ? [] : Array.isArray(tag) ? tag : [tag];
  response.json({ tags });
});
```

In single-application mode, `request.host` still reflects the request hostname according to `trustProxy`, while `request.isDefaultHost` is `false`. The `onRequestEnd` metadata has `virtualHost: null` in this mode. In manager mode, host selection determines the selected application.

Hostnames are normalized before selection; IPv6 host headers are parsed without their port. `MinahasaRequest<Shape>` and `RequestHandler<Shape>` describe TypeScript shapes, but do not validate runtime input. `request.json<T>()` is likewise a type annotation, not validation.

`GET /search?tag=node&tag=http` returns `{"tags":["node","http"]}`.

## Reading the body

Use `await request.text()` for UTF-8 text or `await request.json()` for parsed JSON. Both helpers share a cached body read and respect the [configured size limit](./configuration.md#server-options). If you use them, let Minahasa consume the request stream.

The raw JSON helper returns `{}` for an empty body and throws a `SyntaxError` for malformed JSON. Use a [route schema](./validation-and-openapi.md) when you need structured input errors, media type checks, or a validated TypeScript value. Read the provider's output from `request.validated` inside the contracted handler.

## Sending a response

- `response.status(code).json(value)` sends JSON with an explicit status.
- `response.send(value)` sends a string, a buffer, or a JSON object.
- `response.status(204).end()` completes a request with an empty body.

```ts
host.post('/echo', async (request, response) => {
  const value = await request.json();
  response.status(200).json({ value });
});
```

Routes with a response schema use `ValidatedResponse` to validate JSON against the selected status. A status without a matching schema passes JSON through without validation. Normal responses do not perform schema validation. See the [response schema rules](./virtual-hosts-and-routing.md#json-response-schemas-status-codes) for status selection and native response methods.

Use `request.formData()`, `request.file()`, and `request.files()` to read forms and uploads. Use `response.sendFile()` or `response.download()` to send files. See the [File Uploads & Responses guide](./file-uploads-and-responses.md) for runnable examples.
