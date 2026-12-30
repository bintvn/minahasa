---
description: Receive multipart uploads, enforce body limits, and serve inline files or downloads with byte-range support.
---

# File Uploads & Responses

Register these routes on a router and mount it on an exported virtual host after installing the dependencies in [Virtual Host Management](./virtual-host-management.md). Use the CLI project setup from [Getting Started](./getting-started.md). Combine the router snippets below in `src/uploads.router.ts`; they share the imports and router declared first. Keep the separately labeled `src/minahasa.ts` entry in its own file. The curl commands assume port `3000` and run from your project directory.

For example, define the routes in `src/uploads.router.ts` and export the router. Register the routes on `uploadsRouter`:

```ts [src/uploads.router.ts]
import { Router, type RequestHandler } from 'minahasa';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';

const uploadsRouter = new Router();
// Add the route blocks below to this file.
export default uploadsRouter;
```

Mount the exported router on a virtual host in a separate entry file. Use port 3000 in your configuration (or omit the port for the default).

```ts [src/minahasa.ts]
import { defineApp } from 'minahasa';
import { VirtualHost } from '@minahasa.js/virtual-host';
import uploadsRouter from './uploads.router.js';

const localhost = new VirtualHost({ default: true, openapi: true });
localhost.router.add(uploadsRouter);
export default defineApp({ vhosts: { localhost } });
```

## Receive and store one file

`request.file('file')` returns the first uploaded file in the `file` field and skips text values. When the field contains no file, it returns `undefined` and this route responds with `400`. Use an application-generated ID as the storage name and preserve the original filename as metadata.

```ts
const uploadDir = resolve('storage', 'uploads');
await mkdir(uploadDir, { recursive: true });

async function storeUpload(file: File) {
  const id = randomUUID();
  const bytes = new Uint8Array(await file.arrayBuffer());
  await writeFile(join(uploadDir, id), bytes, { flag: 'wx' });
  return { id, originalName: file.name, size: file.size };
}

uploadsRouter.post('/uploads', {
  maxBodyBytes: 10 * 1024 * 1024,
  async handler(request, response) {
    const file = await request.file('file');
    if (!file) {
      response.status(400).json({ error: 'The file field is required.' });
      return;
    }

    response.status(201).json(await storeUpload(file));
  },
});
```

With a `photo.jpg` file in the current directory, send it as multipart form data. A successful response has status `201` and includes `id`, `originalName`, and `size` in bytes.

```powershell
curl.exe -i -F "file=@./photo.jpg" http://localhost:3000/uploads
```

## Receive multiple files and text fields

Repeat the `attachments` field in one multipart form. `request.files('attachments')` preserves file order and returns `[]` if the field contains no files. Use `request.formData()` to read text fields from the same parsed form. This route reuses `storeUpload()` from the single-file example.

```ts
uploadsRouter.post('/attachments', {
  maxBodyBytes: 10 * 1024 * 1024,
  async handler(request, response) {
    const attachments = await request.files('attachments');
    const form = await request.formData();
    const title = form.get('title');
    const saved = [];

    for (const file of attachments) {
      saved.push(await storeUpload(file));
    }

    response
      .status(201)
      .json({ title: typeof title === 'string' ? title : null, attachments: saved });
  },
});
```

```powershell
curl.exe -i -F "title=Trip photos" -F "attachments=@./photo.jpg" -F "attachments=@./second.jpg" http://localhost:3000/attachments
```

## Upload limits and errors

`request.formData()` supports `multipart/form-data` and `application/x-www-form-urlencoded`. It parses uploads in memory and caches the parsed form for the request. `maxBodyBytes` counts the complete request body, including multipart boundaries, part headers, text fields, and file bytes. Set it on the route or use the [application default](./configuration.md#server-options), which is 1 MiB unless configured.

| Status                       | Condition                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400 Bad Request`            | The form is malformed, such as a multipart body with a missing boundary. The single-file example also returns `400` when the field contains no file. |
| `413 Payload Too Large`      | The complete request body exceeds the active `maxBodyBytes` limit.                                                                                   |
| `415 Unsupported Media Type` | The request is missing `Content-Type` or uses a media type other than the two supported form types.                                                  |

## Serve files inline and as downloads

`response.sendFile()` sends an inline response. `response.download()` uses `Content-Disposition: attachment` to prompt a download. Return or await either helper so it can finish the transfer or pass an error to the virtual host's `onError` handler.

Place `photo.jpg` and `intro.mp4` in `media/` and a sample `monthly.pdf` in `reports/`. The PDF example reads a fixture into `pdfBuffer`, which you can substitute with the buffer returned by a report generator. Register both `GET` and `HEAD` to let clients read the video or fetch just its headers.

```ts
const mediaRoot = resolve('media');
const pdfBuffer = await readFile(resolve('reports', 'monthly.pdf'));

uploadsRouter.get('/image', (_request, response) =>
  response.sendFile('photo.jpg', { root: mediaRoot }),
);

const serveVideo: RequestHandler = (_request, response) =>
  response.sendFile('intro.mp4', { root: mediaRoot });

uploadsRouter.get('/video', serveVideo);
uploadsRouter.head('/video', serveVideo);

uploadsRouter.get('/report', (_request, response) =>
  response.download(pdfBuffer, { filename: 'Monthly report.pdf' }),
);
```

You can also send a Node.js `Readable`, such as a stream that produces rows on demand. Document binary and other non-JSON media using `openapi.responses` when [OpenAPI](./validation-and-openapi.md) is enabled for the host.

```ts
uploadsRouter.get('/export.csv', {
  openapi: {
    responses: {
      200: { description: 'CSV export', content: { 'text/csv': {} } },
    },
  },
  handler(_request, response) {
    const rows = Readable.from(['name,total\n', 'Minahasa,42\n']);
    return response.download(rows, { filename: 'export.csv' });
  },
});
```

## Sources and response options

Both helpers accept the public `FileResponseSource` and `FileResponseOptions` types from `minahasa`.

| Source                   | Content length                  | Byte ranges              |
| ------------------------ | ------------------------------- | ------------------------ |
| Local path (`string`)    | Size of the opened regular file | Yes                      |
| `Buffer` or `Uint8Array` | Byte length                     | Yes                      |
| `Blob` or `File`         | Blob size                       | Yes                      |
| Node.js `Readable`       | Optional `contentLength`        | Full sequential response |

| Option          | Behavior                                                                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `root`          | Limits a relative local path to an application-controlled directory. Use it when the request supplies the path. The resolved path and any symlink target must stay inside the root. Missing paths and paths outside the root return `404` by default. |
| `filename`      | Sets the name presented to the browser. The default comes from the local path's basename or `File.name`. Minahasa removes path components and control characters and sends an ASCII fallback with a UTF-8 `filename*` for Unicode names.              |
| `contentType`   | Overrides an existing `Content-Type` header, a nonempty blob type, and extension-based detection, in that order. Unknown types use `application/octet-stream`.                                                                                        |
| `contentLength` | Sets the byte length for a `Readable` when known. Other sources supply their own size. An unknown-length stream omits `Content-Length`.                                                                                                               |

## Check headers and byte ranges

Local files, byte arrays, and blobs advertise `Accept-Ranges: bytes`. A `GET` that would return `200` can serve one closed range (`bytes=0-99`), open-ended range (`bytes=100-`), or suffix range (`bytes=-100`). Malformed or multi-range requests receive the full response. If the request includes `If-Range`, the server sends the full response unless the validator matches an `ETag` or `Last-Modified` header set by the application. See [HTTP range requests](https://www.rfc-editor.org/rfc/rfc9110.html#section-14).

Choose an `intro.mp4` file of at least 100 bytes and use its size to request a range that starts beyond the end of the file.

```powershell
curl.exe -I http://localhost:3000/video
curl.exe -sS -D - -o video-part.bin -H "Range: bytes=0-99" http://localhost:3000/video
$videoSize = (Get-Item ./media/intro.mp4).Length
curl.exe -i -H "Range: bytes=$videoSize-" http://localhost:3000/video
```

| Status                      | Expected result                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `200 OK`                    | `HEAD` returns `Content-Type: video/mp4`, `Accept-Ranges: bytes`, and the full `Content-Length`, with no body. A normal `GET` also sends the full body. |
| `206 Partial Content`       | `Content-Range: bytes 0-99/<size>` and `Content-Length: 100`. The output file contains the first 100 bytes.                                             |
| `416 Range Not Satisfiable` | `Content-Range: bytes */<size>` and `Content-Length: 0` for the range that starts beyond the last byte.                                                 |

File responses do not use JSON response validation. A stream failure or a `contentLength` mismatch can fail the transfer. If headers have already been sent or the client disconnects, the server cannot replace the response with a JSON error and may destroy the connection. Await or return the helper so errors can reach the host handler when possible.
