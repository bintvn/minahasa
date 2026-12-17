import type { RouteHandler } from 'minahasa';
import type { UserService } from './user.service.js';
import type {
  createUserSchema,
  deleteUserSchema,
  getAllSchema,
  getByIdSchema,
  updateUserSchema,
  UserBaseSchema,
} from './user.schema.js';
import { BaseControler } from '../../core/base.controller.js';
import { NotFoundError } from '../../errors.js';

export class UserController extends BaseControler {
  public readonly name = 'user';

  constructor(private readonly userService: UserService) {
    super(userService);
  }

  getAll: RouteHandler<typeof getAllSchema> = async (_request, response) => {
    const data = await this.userService.getAll();
    const responseData: UserBaseSchema[] = data.map((data) => data.toJson());

    response.json(responseData);
  };

  getById: RouteHandler<typeof getByIdSchema> = async (request, response) => {
    const data = await this.userService.getById(request.validated.params.id);

    if (!data) throw new NotFoundError(`User with ID ${request.validated.params.id} is not found`);

    response.json({
      ...data,
    });
  };

  create: RouteHandler<typeof createUserSchema> = async (request, response) => {
    const data = await this.userService.create(request.validated.body);

    return response.status(201).json({
      ...data,
    });
  };

  update: RouteHandler<typeof updateUserSchema> = async (request, response) => {
    await this.userService.update(request.validated.params.id, request.validated.body);

    return response.status(204).end();
  };

  delete: RouteHandler<typeof deleteUserSchema> = async (request, response) => {
    await this.userService.delete(request.validated.params.id);

    return response.status(204).end();
  };
}
