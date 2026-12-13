import type { RouteHandler } from 'minahasa';
import type { UserService } from './user.service.js';
import type {
  createUserSchema,
  deleteUserSchema,
  getAllSchema,
  getByIdSchema,
  updateUserSchema,
} from './user.schema.js';
import { BaseControler } from '../../core/base.controller.js';

export class UserController extends BaseControler {
  public readonly name = 'user';

  constructor(private readonly userService: UserService) {
    super(userService);
  }

  getAll: RouteHandler<typeof getAllSchema> = (_request, response) => {
    const data = this.userService.getAll();

    response.json(data);
  };

  getById: RouteHandler<typeof getByIdSchema> = (request, response) => {
    const data = this.userService.getById(request.validated.params.id);

    response.json(data);
  };

  create: RouteHandler<typeof createUserSchema> = (request, response) => {
    const data = this.userService.create(request.validated.body);

    return response.status(201).json(data);
  };

  update: RouteHandler<typeof updateUserSchema> = (request, response) => {
    const user = this.userService.update(request.validated.params.id, request.validated.body);

    return response.json(user);
  };

  delete: RouteHandler<typeof deleteUserSchema> = (request, response) => {
    this.userService.delete(request.validated.params.id);

    return response.status(204).end();
  };
}
