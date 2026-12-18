import { VirtualHost } from '@minahasa.js/virtual-host';
import { Router } from 'minahasa';
import { users } from './user.data.js';
import { generateHtml } from 'porterman';
import { registerRouter } from 'porterman/minahasa';

const openapiEndpoint = '/openapi.json';
const html = await generateHtml({
  openapiSpecUrl: openapiEndpoint,
});

const localhost = new VirtualHost({
  host: 'localhost',
  default: true,
  openapi: {
    enabled: true,
    endpoint: openapiEndpoint,
    includeUndocumented: false,
  },
});

localhost.use(
  registerRouter({
    html,
    path: '/docs',
  }),
);

localhost.get('/', (request, response) => {
  response.status(200).json({
    success: true,
    host: request.host,
    message: 'Welcome to Minahasa.js Standalone Example',
  });
});

const userRouter = new Router();

userRouter.get('/', (_request, response) => {
  const data = Array.from(users.values());

  response.status(200).json({
    success: true,
    data,
  });
});

userRouter.get<{
  params: { id: string };
}>('/:id', {
  openapi: {
    tags: ['Users'],
    operationId: 'userDetail',
    summary: 'Get User Detail by User ID',
    description: 'Get detail of user data with relations if available.',
    responses: {
      '200': {
        description: 'Found User',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['success', 'data'],
              properties: {
                success: { type: 'boolean', const: true },
                data: {
                  type: 'object',
                  required: ['id', 'name', 'email'],
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    email: { type: 'string' },
                  },
                },
              },
            },
          },
        },
      },
      '404': {
        description: 'User not found',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['success', 'message'],
              properties: {
                success: { type: 'boolean', const: false },
                message: { type: 'string', example: 'User with ID 1 is not found' },
              },
            },
          },
        },
      },
    },
  },
  handler: (request, response, next) => {
    const userId = request.params.id;
    const user = users.get(userId);

    if (!user) return next(new Error(`User with ID ${userId} is not found!`));

    response.status(200).json({
      success: true,
      data: users.get(userId),
    });
  },
});

localhost.router.add(userRouter, '/users');

localhost.onError((error, _request, response) => {
  if (error instanceof Error) {
    const status: number = error.message.includes('not found') ? 404 : 400;

    return response.status(status).json({
      success: false,
      message: error.message,
    });
  }

  console.error(error);

  return response.status(500).json({
    success: false,
    message: 'Internal server error. Please check console',
  });
});

export default localhost;
