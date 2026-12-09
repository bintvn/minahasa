import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

const require = createRequire(import.meta.url);
const { Minahasa } =
  process.env.MINAHASA_TEST_FORMAT === 'cjs' ? require('minahasa') : await import('minahasa');

const media = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
const pdf = Buffer.from('%PDF-1.7\nexample');
const uploaded = Buffer.from([0, 128, 255, 13, 10, 65]);
const reportName = 'Résumé bulanan.pdf';
const jsonSchema = { responses: { 400: z.object({ error: z.string() }) } };
const app = new Minahasa({ host: '127.0.0.1', port: 0, maxBodyBytes: 1024 });
const host = app.vhost.create({
  default: true,
  autoStart: true,
  openapi: { includeUndocumented: false },
});
const errorHost = app.vhost.create({ host: 'errors.example.test', autoStart: true });
let directory;
let mediaRoot;
let uploadDir;
let origin;
let streamClosed;

before(async () => {
  directory = await fs.mkdtemp(join(tmpdir(), 'minahasa-files-'));
  mediaRoot = join(directory, 'media');
  uploadDir = join(directory, 'storage', 'uploads');
  const outside = join(directory, 'media-other');
  await Promise.all([
    fs.mkdir(mediaRoot),
    fs.mkdir(uploadDir, { recursive: true }),
    fs.mkdir(outside),
  ]);
  await Promise.all([
    fs.writeFile(join(mediaRoot, 'intro.mp4'), media),
    fs.writeFile(join(mediaRoot, 'photo.JPG'), uploaded),
    fs.writeFile(join(mediaRoot, 'empty'), ''),
    fs.writeFile(join(outside, 'sample.txt'), 'outside media'),
    fs.symlink(outside, join(mediaRoot, 'outside'), 'junction'),
    fs.symlink(mediaRoot, join(directory, 'alias'), 'junction'),
  ]);
  const server = await app.listen({ printBanner: false });
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await app.close({ timeout: 1000 });
  if (directory) await fs.rm(directory, { recursive: true, force: true });
});

host.post('/uploads', {
  maxBodyBytes: 10 * 1024 * 1024,
  async handler(request, response) {
    const file = await request.file('file');
    if (!file) {
      response.status(400).json({ error: 'The file field is required.' });
      return;
    }
    const id = randomUUID();
    await fs.writeFile(join(uploadDir, id), new Uint8Array(await file.arrayBuffer()), {
      flag: 'wx',
    });
    response.status(201).json({ id, originalName: file.name, size: file.size });
  },
});

host.post('/attachments', {
  async handler(request, response) {
    const [files, first, form, otherForm, text] = await Promise.all([
      request.files('attachments'),
      request.file('attachments'),
      request.formData(),
      request.formData(),
      request.text(),
    ]);
    assert.equal(form, otherForm);
    assert.equal(first, files[0]);
    assert.deepEqual(await request.files('title'), []);
    assert.equal(await request.file('missing'), undefined);
    assert.match(text, /name="title"/);
    response.json({ names: files.map((file) => file.name), title: form.get('title') });
  },
});

const formHandler = async (request, response) => {
  const form = await request.formData();
  response.json([...form]);
};
host.post('/form', formHandler);
host.post('/limited', { maxBodyBytes: 20, handler: formHandler });
host.post('/cached', {
  maxBodyBytes: 50,
  async handler(request, _response, next) {
    await request.formData();
    next();
  },
});
host.post('/cached', { maxBodyBytes: 5, handler: formHandler });
host.post('/body', async (request, response) => {
  const json = await request.json();
  response.json({ json, text: await request.text() });
});
host.post('/contract-body', {
  maxBodyBytes: 20,
  schema: { body: z.object({ name: z.string() }) },
  handler(request, response) {
    response.json(request.validated.body);
  },
});

const serveVideo = (_request, response) => response.sendFile('intro.mp4', { root: mediaRoot });
host.get('/video', {
  openapi: {
    responses: {
      200: { description: 'Full video', content: { 'video/mp4': {} } },
      206: { description: 'Video byte range', content: { 'video/mp4': {} } },
    },
  },
  handler: serveVideo,
});
host.head('/video', serveVideo);
host.get('/image', (_request, response) => response.sendFile('photo.JPG', { root: mediaRoot }));
host.get('/report', (_request, response) => response.download(pdf, { filename: reportName }));
host.get('/blob', (_request, response) =>
  response.sendFile(new Blob([media], { type: 'video/webm' })),
);
host.get('/file', (_request, response) => response.sendFile(new File([media], 'archive.zip')));
host.get('/unknown', (_request, response) => response.sendFile(new Uint8Array(uploaded)));
host.get('/empty', (_request, response) => response.sendFile('empty', { root: mediaRoot }));
host.get('/asset', (request, response) =>
  response.sendFile(request.query.path, { root: mediaRoot }),
);
host.get('/alias', (_request, response) =>
  response.sendFile('intro.mp4', { root: join(directory, 'alias') }),
);
host.get('/local-path', (_request, response) => response.sendFile(join(mediaRoot, 'intro.mp4')));
host.get('/filename', (_request, response) =>
  response.download(pdf, { filename: 'outer\\inner/ report\r\n.pdf ' }),
);
host.get('/header-type', (_request, response) =>
  response
    .setHeader('Content-Type', 'image/png')
    .sendFile(new File([pdf], 'report.pdf', { type: 'image/gif' })),
);
host.get('/option-type', (_request, response) =>
  response
    .setHeader('Content-Type', 'image/png')
    .download(new Blob([pdf], { type: 'image/gif' }), { contentType: 'application/pdf' }),
);
host.get('/etag', (_request, response) => response.setHeader('ETag', '"video-v1"').sendFile(media));
host.get('/date', (_request, response) =>
  response.setHeader('Last-Modified', 'Wed, 09 Dec 2026 02:30:00 GMT').sendFile(media),
);
host.get('/inline-status', (_request, response) => response.status(202).sendFile(media));
host.get('/download-status', (_request, response) => response.status(202).download(media));
host.get('/contract-inline', {
  schema: jsonSchema,
  handler: (_request, response) => response.status(202).sendFile(media),
});
host.get('/contract-download', {
  schema: jsonSchema,
  handler: (_request, response) => response.status(202).download(media),
});
host.get('/contract-json', {
  schema: jsonSchema,
  handler: (_request, response) => response.status(400).json({ error: 'Validated JSON' }),
});

host.get('/known-stream', (_request, response) =>
  response.sendFile(Readable.from([media]), { contentLength: media.length }),
);
host.get('/stream', (_request, response) =>
  response.setHeader('Content-Length', media.length).sendFile(Readable.from([media])),
);
host.get('/empty-stream', (_request, response) => response.sendFile(Readable.from([])));
host.get('/short-stream', (_request, response) =>
  response.sendFile(Readable.from([]), { contentLength: 10 }),
);
host.get('/abort-stream', (_request, response) => {
  const stream = Readable.from(
    (async function* () {
      try {
        for (;;) {
          yield Buffer.alloc(64 * 1024);
          await delay(5);
        }
      } finally {
        streamClosed();
      }
    })(),
  );
  return response.sendFile(stream);
});

function brokenStream() {
  return new Readable({
    read() {
      this.destroy(new Error('Read failed'));
    },
  });
}

host.get('/read-failure', (_request, response) =>
  response.sendFile(brokenStream(), { filename: 'bad.mp4' }),
);
errorHost.onError((error, _request, response) => {
  assert.equal(response.headersSent, false);
  assert.equal(response.hasHeader('Content-Disposition'), false);
  response.status(error.statusCode ?? 503).json({ handled: error.message });
});
errorHost.get('/missing', (_request, response) =>
  response.download('missing', { root: mediaRoot }),
);
errorHost.get('/read-failure', (_request, response) =>
  response.sendFile(brokenStream(), { filename: 'bad.mp4' }),
);
errorHost.post('/form', formHandler);

function http(path, init) {
  return fetch(`${origin}${path}`, { signal: AbortSignal.timeout(3000), ...init });
}

async function bytes(response) {
  return Buffer.from(await response.arrayBuffer());
}

test('uploads exact bytes under a generated ID and returns the original name', async () => {
  const body = new FormData();
  body.append('file', 'ignore this value');
  body.append('file', new File([uploaded], 'foto.jpg', { type: 'image/jpeg' }));
  let response = await http('/uploads', { method: 'POST', body });
  assert.equal(response.status, 201);
  const { id, originalName, size } = await response.json();
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(originalName, 'foto.jpg');
  assert.equal(size, uploaded.length);
  assert.deepEqual(await fs.readFile(join(uploadDir, id)), uploaded);

  body.delete('file');
  body.set('file', 'text only');
  response = await http('/uploads', { method: 'POST', body });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'The file field is required.' });
});

test('multipart helpers share parsed files and preserve order across mixed values', async () => {
  const body = new FormData();
  body.append('title', 'Trip photos');
  body.append('attachments', new File([uploaded], 'first.jpg'));
  body.append('attachments', 'text in the same field');
  body.append('attachments', new File([''], 'empty.txt'));
  const response = await http('/attachments', { method: 'POST', body });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    title: 'Trip photos',
    names: ['first.jpg', 'empty.txt'],
  });
});

test('form parsing handles URL encoding, malformed bodies, media types and byte limits', async () => {
  const post = (path, body, type) =>
    http(path, {
      method: 'POST',
      body,
      ...(type && { headers: { 'content-type': type } }),
    });
  const formType = 'application/x-www-form-urlencoded';
  const urlencoded = await post(
    '/form',
    new URLSearchParams([
      ['title', 'A + B'],
      ['title', 'é'],
    ]),
  );
  assert.deepEqual(await urlencoded.json(), [
    ['title', 'A + B'],
    ['title', 'é'],
  ]);
  const exact = await post('/limited', `key=${'x'.repeat(16)}`, formType);
  assert.equal(exact.status, 200);
  await exact.text();
  const multipart = new FormData();
  multipart.append('file', new File(['x'], 'tiny.txt'));
  const cases = [
    [await post('/form', 'x', 'multipart/form-data'), 400, 'Malformed Form Data'],
    [
      await post(
        '/form',
        '--cut\r\nContent-Disposition: form-data; name="field"\r\n\r\nvalue',
        'multipart/form-data; boundary=cut',
      ),
      400,
      'Malformed Form Data',
    ],
    [await post('/form', '{}', 'application/json'), 415, 'Unsupported Media Type'],
    [await post('/form', 'x'.repeat(1025), formType), 413, 'Payload Too Large'],
    [await post('/limited', multipart), 413, 'Payload Too Large'],
    [await post('/cached', 'title=cached', formType), 413, 'Payload Too Large'],
  ];
  for (const [response, status, error] of cases) {
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error, location: 'body', issues: [] });
  }
});

test('text and JSON share the raw body and preserve existing JSON contract errors', async () => {
  const post = (path, body) =>
    http(path, { method: 'POST', body, headers: { 'content-type': 'application/json' } });
  const text = '{"name":"Minahasa é"}';
  assert.deepEqual(await (await post('/body', text)).json(), {
    text,
    json: { name: 'Minahasa é' },
  });
  assert.deepEqual(await (await post('/body', '')).json(), { text: '', json: {} });
  for (const [body, status, error] of [
    ['invalid-json', 400, 'Malformed JSON'],
    [JSON.stringify({ name: 'x'.repeat(21) }), 413, 'Payload Too Large'],
  ]) {
    const response = await post('/contract-body', body);
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error, location: 'body', issues: [] });
  }
});

test('file sources supply type, disposition and size including Unicode filenames', async () => {
  const cases = [
    ['/image', 'image/jpeg', 'inline; filename="photo.JPG"', uploaded],
    [
      '/report',
      'application/pdf',
      'attachment; filename="R_sum_ bulanan.pdf"; filename*=UTF-8\'\'R%C3%A9sum%C3%A9%20bulanan.pdf',
      pdf,
    ],
    ['/blob', 'video/webm', 'inline', media],
    ['/file', 'application/zip', 'inline; filename="archive.zip"', media],
    ['/unknown', 'application/octet-stream', 'inline', uploaded],
    ['/empty', 'application/octet-stream', 'inline; filename="empty"', Buffer.alloc(0)],
    ['/filename', 'application/pdf', 'attachment; filename="report.pdf"', pdf],
  ];
  for (const [path, type, disposition, body] of cases) {
    const response = await http(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), type);
    assert.equal(response.headers.get('content-disposition'), disposition);
    assert.equal(response.headers.get('content-length'), String(body.length));
    assert.equal(response.headers.get('accept-ranges'), 'bytes');
    assert.deepEqual(await bytes(response), body);
  }
  for (const [path, type] of [
    ['/header-type', 'image/png'],
    ['/option-type', 'application/pdf'],
  ]) {
    const response = await http(path);
    assert.equal(response.headers.get('content-type'), type);
    assert.deepEqual(await bytes(response), pdf);
  }
});

test('serves closed, open and suffix ranges for files, buffers and blobs', async () => {
  for (const [path, range, start, end, original] of [
    ['/video', 'bytes=33-71', 33, 71, media],
    ['/video', 'bytes=250-', 250, 255, media],
    ['/video', 'bytes=-3', 253, 255, media],
    ['/video', 'bytes=250-99999999999999999999', 250, 255, media],
    ['/video', 'bytes=-99999999999999999999', 0, 255, media],
    ['/report', 'bytes=2-5', 2, 5, pdf],
    ['/blob', 'bytes=3-7', 3, 7, media],
  ]) {
    const response = await http(path, { headers: { range } });
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), `bytes ${start}-${end}/${original.length}`);
    assert.equal(response.headers.get('content-length'), String(end - start + 1));
    assert.deepEqual(await bytes(response), original.subarray(start, end + 1));
  }
});

test('returns 416 for valid unsatisfiable ranges and full bodies for invalid ranges', async () => {
  for (const [path, range, size] of [
    ['/video', 'bytes=99999999999999999999-', media.length],
    ['/video', 'bytes=-0', media.length],
    ['/empty', 'bytes=0-', 0],
  ]) {
    const response = await http(path, { headers: { range } });
    assert.equal(response.status, 416);
    assert.equal(response.headers.get('content-range'), `bytes */${size}`);
    assert.equal(response.headers.get('content-length'), '0');
    assert.equal((await bytes(response)).length, 0);
  }
  for (const range of ['invalid', 'bytes=9-2', 'bytes=0-1,3-5', 'items=0-1']) {
    const response = await http('/video', { headers: { range } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-range'), null);
    assert.deepEqual(await bytes(response), media);
  }
});

test('HEAD returns full file headers without a body and OpenAPI lists binary media', async () => {
  const response = await http('/video', { method: 'HEAD', headers: { range: 'bytes=1-2' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'video/mp4');
  assert.equal(response.headers.get('content-length'), String(media.length));
  assert.equal(response.headers.get('content-disposition'), 'inline; filename="intro.mp4"');
  assert.equal(response.headers.get('accept-ranges'), 'bytes');
  assert.equal(response.headers.get('content-range'), null);
  assert.equal((await bytes(response)).length, 0);
  const doc = await (await http('/openapi.json')).json();
  assert.deepEqual(doc.paths['/video'].get.responses['206'].content, { 'video/mp4': {} });
});

test('If-Range requires a matching strong ETag or matching Last-Modified date', async () => {
  for (const [path, validator, expected] of [
    ['/video', '"video-v1"', 200],
    ['/etag', '"old"', 200],
    ['/etag', 'W/"video-v1"', 200],
    ['/etag', '"video-v1"', 206],
    ['/date', 'Wed, 09 Dec 2026 02:30:00 GMT', 206],
    ['/date', 'Wed, 09 Dec 2026 02:30:01 GMT', 200],
  ]) {
    const response = await http(path, { headers: { range: 'bytes=1-2', 'if-range': validator } });
    assert.equal(response.status, expected);
    assert.deepEqual(await bytes(response), expected === 206 ? media.subarray(1, 3) : media);
  }
});

test('root confines resolved paths and symlink targets to regular files', async () => {
  for (const value of [
    'missing.mp4',
    '../media-other/sample.txt',
    'outside/sample.txt',
    './',
    join(mediaRoot, 'intro.mp4'),
  ]) {
    const response = await http(`/asset?${new URLSearchParams({ path: value })}`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Not Found' });
  }
  for (const url of ['/asset?path=intro.mp4', '/local-path', '/alias']) {
    assert.deepEqual(await bytes(await http(url)), media);
  }
});

test('status chaining works for file helpers on ordinary and JSON contract routes', async () => {
  for (const [path, disposition] of [
    ['/inline-status', 'inline'],
    ['/download-status', 'attachment'],
    ['/contract-inline', 'inline'],
    ['/contract-download', 'attachment'],
  ]) {
    const response = await http(path, { headers: { range: 'bytes=0-1' } });
    assert.equal(response.status, 202);
    assert.equal(response.headers.get('content-disposition'), disposition);
    assert.equal(response.headers.get('content-range'), null);
    assert.deepEqual(await bytes(response), media);
  }
  const response = await http('/contract-json');
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Validated JSON' });
});

test('sequential streams send full content and only set a known Content-Length', async () => {
  for (const [path, length, expected] of [
    ['/known-stream', String(media.length), media],
    ['/stream', null, media],
    ['/empty-stream', null, Buffer.alloc(0)],
  ]) {
    const response = await http(path, { headers: { range: 'bytes=1-2' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-length'), length);
    assert.equal(response.headers.get('accept-ranges'), null);
    assert.deepEqual(await bytes(response), expected);
  }
  const response = await http('/short-stream');
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Internal Server Error' });
});

test('vhost onError can handle missing files, form errors and pre-header read failures', async () => {
  const headers = { host: 'errors.example.test' };
  for (const [path, method, status, handled] of [
    ['/missing', 'GET', 404, 'Not Found'],
    ['/read-failure', 'GET', 503, 'Read failed'],
    ['/form', 'POST', 415, 'Unsupported Media Type'],
  ]) {
    // Node's fetch owns the Host header, so use the native HTTP client for virtual host routing.
    const body = await new Promise((resolve, reject) => {
      const request = httpRequest(`${origin}${path}`, { method, headers }, async (response) => {
        try {
          assert.equal(response.statusCode, status);
          let data = '';
          for await (const chunk of response) data += chunk;
          resolve(JSON.parse(data));
        } catch (error) {
          reject(error);
        }
      });
      request.on('error', reject);
      request.end();
    });
    assert.deepEqual(body, { handled });
  }
  const fallback = await http('/read-failure');
  assert.equal(fallback.status, 500);
  assert.equal(fallback.headers.get('content-disposition'), null);
  assert.deepEqual(await fallback.json(), { error: 'Internal Server Error' });
});

test('a read failure after headers stops the response and destroys the source', async () => {
  const failRead = Promise.withResolvers();
  let stream;
  host.get('/late-read-failure', (_request, response) => {
    stream = Readable.from(
      (async function* () {
        yield media;
        await failRead.promise;
        throw new Error('Read failed after the first chunk');
      })(),
    );
    return response.sendFile(stream);
  });
  const response = await http('/late-read-failure');
  assert.equal(response.status, 200);
  failRead.resolve();
  await assert.rejects(response.arrayBuffer());
  assert.equal(stream.destroyed, true);
});

test('client disconnect destroys a sequential source and closes a local file descriptor', async (t) => {
  const closed = Promise.withResolvers();
  streamClosed = closed.resolve;
  const partial = await http('/abort-stream');
  const reader = partial.body.getReader();
  await reader.read();
  await reader.cancel();
  await closed.promise;

  const path = join(mediaRoot, 'large.mp4');
  await fs.writeFile(path, '');
  await fs.truncate(path, 32 * 1024 * 1024);
  const open = fs.open;
  let handle;
  let fileStream;
  const responseClosed = Promise.withResolvers();
  host.get('/abort-file', async (_request, response) => {
    await response.sendFile('large.mp4', { root: mediaRoot });
    responseClosed.resolve();
  });
  t.mock.method(fs, 'open', async (...args) => {
    const opened = await open(...args);
    if (args[0] === path) {
      handle = opened;
      const createReadStream = handle.createReadStream.bind(handle);
      handle.createReadStream = (...opts) => (fileStream = createReadStream(...opts));
    }
    return opened;
  });
  syncBuiltinESMExports();
  try {
    const fileResponse = await http('/abort-file');
    const fileReader = fileResponse.body.getReader();
    await fileReader.read();
    await fileReader.cancel();
    await responseClosed.promise;
    assert.equal(fileStream.destroyed, true);
    assert.ok(fileStream.bytesRead < 32 * 1024 * 1024);
    assert.equal(handle.fd, -1);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});
