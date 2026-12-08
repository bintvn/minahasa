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
