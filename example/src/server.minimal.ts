import Minahasa from 'minahasa';
import {
  getPostById,
  getPosts,
  getUserById,
  getUserPosts,
  getUsers,
  getUserWithPost,
} from './sample-data.js';
import { NotFoundError } from './errors.js';
import { handleOnError, handleOnRouteNotFound } from './middlewares.js';

const server = new Minahasa({
  host: 'localhost',
  port: 3000,
  // trust nginx/cloudflare proxy
  trustProxy: true,
  openapi: {
    includeUndocumented: true,
    enabled: true,
  },
});

server.get('/', (_request, response) => {
  response.json({ success: true, message: 'Welcome to MinahasaJS!' });
});

server.get('/posts', (_request, response) => {
  response.json({ success: true, data: getPosts() });
});

server.get<{ params: { id: string } }>('/posts/:id', (request, response) => {
  const id = request.params.id;
  const data = getPostById(id);

  if (!data) throw new NotFoundError(`Post with ID ${id} is not found!`);

  response.json({ success: true, data });
});

server.get('/users', (_request, response) => {
  response.json({ success: true, data: getUsers() });
});

server.get<{ params: { id: string } }>('/users/:id', (request, response) => {
  const id = request.params.id;
  const data = getUserById(id);

  if (!data) throw new NotFoundError(`User with ID ${id} is not found!`);

  response.json({ success: true, data });
});

server.get<{ params: { id: string; postId: string } }>(
  '/users/:id/post/:postId',
  (request, response) => {
    const userId = request.params.id;
    const postId = request.params.postId;
    const data = getUserWithPost(userId, postId);

    if (!data)
      throw new NotFoundError(`User with ID ${userId} and Post with ID ${postId} is not found!`);

    response.json({ success: true, data });
  },
);

server.get<{ params: { id: string } }>('/users/:id/posts', (request, response) => {
  const id = request.params.id;
  const data = getUserPosts(id);

  if (!data) throw new NotFoundError(`User with ID ${id} is not found!`);

  response.json({ success: true, data });
});

server.onError(handleOnError);
server.onNotFound(handleOnRouteNotFound);

await server.listen();
