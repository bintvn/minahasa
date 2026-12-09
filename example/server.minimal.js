import Minahasa from 'minahasa';
import {
  getPostById,
  getPosts,
  getUserById,
  getUserPosts,
  getUsers,
  getUserWithPost,
} from './sample-data.js';
import { handleOnError, NotFoundError } from './errors.js';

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
  response.json({ success: true, data: getPosts() });
});

server.get('/posts/:id', (request, response) => {
  const id = request.params.id;
  const data = getPostById(id);

  if (!data) throw new NotFoundError(`Post with ID ${id} is not found!`);

  response.json({ success: true, data });
});

server.get('/users', (request, response) => {
  response.json({ success: true, data: getUsers() });
});

server.get('/users/:id', (request, response) => {
  const id = request.params.id;
  const data = getUserById(id);

  if (!data) throw new NotFoundError(`User with ID ${id} is not found!`);

  response.json({ success: true, data });
});

server.get('/users/:id/post/:postId', (request, response) => {
  const userId = request.params.id;
  const postId = request.params.postId;
  const data = getUserWithPost(userId, postId);

  if (!data)
    throw new NotFoundError(`User with ID ${userId} and Post with ID ${postId} is not found!`);

  response.json({ success: true, data });
});

server.get('/users/:id/posts', (request, response) => {
  const id = request.params.id;
  const data = getUserPosts(id);

  if (!data) throw new NotFoundError(`User with ID ${id} is not found!`);

  response.json({ success: true, data });
});

server.onError(handleOnError);

server.onNotFound((request, response) => {
  response.json({
    success: false,
    error: 'Route not found!',
    code: 'ROUTE_NOT_FOUND',
    path: request.path,
  });
});

await server.listen();
