import { Router } from 'minahasa';
import type { UserController } from './user.controller.js';
import type { UserModule } from './index.js';

const createRouter = (controller: UserController, schema: UserModule['schemas']) => {
  const router = new Router();

  router.get('/', (request, response) => {
    response.json({
      success: true,
      host: request.host,
    });
  });

  router.get('/users', {
    schema: schema.getAllSchema,
    openapi: { tags: ['Users'], summary: 'List users', operationId: 'listUsers' },
    handler: controller.getAll,
  });

  router.post('/users', {
    schema: schema.createUserSchema,
    openapi: { tags: ['Users'], summary: 'Create a user', operationId: 'createUser' },
    handler: controller.create,
  });

  router.get('/users/:id', {
    schema: schema.getByIdSchema,
    openapi: {
      tags: ['Users'],
      summary: 'Get a user',
      operationId: 'getUser',
    },
    handler: controller.getById,
  });

  router.patch('/users/:id', {
    schema: schema.updateUserSchema,
    openapi: {
      tags: ['Users'],
      summary: 'Update a user name',
      operationId: 'updateUser',
      responses: {
        204: { description: 'User updated' },
      },
    },
    handler: controller.update,
  });

  router.delete('/users/:id', {
    schema: schema.deleteUserSchema,
    openapi: {
      tags: ['Users'],
      summary: 'Delete a user',
      operationId: 'deleteUser',
      responses: {
        204: { description: 'User deleted' },
      },
    },
    handler: controller.delete,
  });

  // Listen when router is disabled
  router.onDisabled((_request, response) => {
    response.status(503).end();
  });

  return router;
};

export default createRouter;
