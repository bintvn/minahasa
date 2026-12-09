import { Router } from 'minahasa';
import z from 'zod';
import { idSchema, notFoundResponse } from '../../common.schema.js';
import { postSchema } from '../post/post.schema.js';
import { getUserById, getUserPosts, getUsers, getUserWithPost, users } from '../../sample-data.js';
import { randomUUID } from 'node:crypto';
import { NotFoundError } from '../../errors.js';
import { userResponse, userSchema } from './user.schema.js';

const router = new Router();
const userParams = z.object({ id: idSchema });
const userPostParams = userParams.extend({ postId: idSchema });
const userBody = z.strictObject({ name: z.string().trim().min(1) });

function requireUser(id: string) {
  const user = getUserById(id);

  if (!user) throw new NotFoundError(`User with ID ${id} is not found!`);

  return user;
}

router.get('/users', {
  schema: {
    responses: {
      200: userResponse.extend({ data: z.array(userSchema) }),
    },
  },
  openapi: { tags: ['Users'], summary: 'List users', operationId: 'listUsers' },
  handler(_request, response) {
    return response.json({ success: true, data: getUsers() });
  },
});

router.post('/users', {
  schema: { body: userBody, responses: { 201: userResponse } },
  openapi: { tags: ['Users'], summary: 'Create a user', operationId: 'createUser' },
  handler(request, response) {
    const data = { id: randomUUID(), name: request.validated.body.name, posts: [] };
    users.push(data);

    return response.status(201).json({ success: true, data });
  },
});

router.get('/users/:id', {
  schema: { params: userParams, responses: { 200: userResponse } },
  openapi: {
    tags: ['Users'],
    summary: 'Get a user',
    operationId: 'getUser',
    responses: { 404: notFoundResponse },
  },
  handler(request, response) {
    const data = requireUser(request.validated.params.id);

    return response.json({ success: true, data });
  },
});

router.patch('/users/:id', {
  schema: { params: userParams, body: userBody, responses: { 200: userResponse } },
  openapi: {
    tags: ['Users'],
    summary: 'Update a user name',
    operationId: 'updateUser',
    responses: { 404: notFoundResponse },
  },
  handler(request, response) {
    const { params, body } = request.validated;
    const data = requireUser(params.id);
    data.name = body.name;

    return response.json({ success: true, data });
  },
});

router.delete('/users/:id', {
  schema: { params: userParams },
  openapi: {
    tags: ['Users'],
    summary: 'Delete a user',
    operationId: 'deleteUser',
    responses: {
      204: { description: 'The user was deleted.' },
      404: notFoundResponse,
    },
  },
  handler(request, response) {
    const { id } = request.validated.params;
    const index = users.findIndex((user) => user.id === id);

    if (index === -1) throw new NotFoundError(`User with ID ${id} is not found!`);

    users.splice(index, 1);
    response.status(204).end();
  },
});

router.get('/users/:id/posts', {
  schema: {
    params: userParams,
    responses: { 200: z.object({ success: z.literal(true), data: z.array(postSchema) }) },
  },
  openapi: {
    tags: ['Users'],
    summary: 'List posts for a user',
    operationId: 'listUserPosts',
    responses: { 404: notFoundResponse },
  },
  handler(request, response) {
    const data = getUserPosts(request.validated.params.id);

    return response.json({ success: true, data });
  },
});

router.get('/users/:id/post/:postId', {
  schema: {
    params: userPostParams,
    responses: { 200: z.object({ success: z.literal(true), data: postSchema }) },
  },
  openapi: {
    tags: ['Users'],
    summary: 'Get a post belonging to a user',
    operationId: 'getUserPost',
    responses: { 404: notFoundResponse },
  },
  handler(request, response) {
    const { id, postId } = request.validated.params;
    const data = getUserWithPost(id, postId);

    if (!data)
      throw new NotFoundError(`User with ID ${id} and Post with ID ${postId} is not found!`);

    return response.json({ success: true, data });
  },
});

export default router;
