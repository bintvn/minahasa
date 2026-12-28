import { Router } from 'minahasa';
import type { User } from './user.data.ts';

const createRouter = (users: Map<string, User>) => {
  const router = new Router();

  router.get('/', (_request, response) => {
    const data = Array.from(users.values());

    response.status(200).json({
      success: true,
      data,
    });
  });

  router.get<{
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

  return router;
};

export default createRouter;
