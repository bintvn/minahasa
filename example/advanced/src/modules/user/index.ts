import BaseModule from '../../core/base.module.js';
import { UserController } from './user.controller.js';
import { UserService } from './user.service.js';
import {
  createUserSchema,
  deleteUserSchema,
  getAllSchema,
  getByIdSchema,
  updateUserSchema,
  userBaseSchema,
  userBodySchema,
  userParamsSchema,
} from './user.schema.js';
import createRouter from './user.router.js';
import type { Container } from '../../core/container.js';
import { UserEntity } from './entities/index.js';

export class UserModule extends BaseModule {
  public override name = 'user';
  public override readonly schemas = {
    userBaseSchema,
    userParamsSchema,
    userBodySchema,
    createUserSchema,
    updateUserSchema,
    getAllSchema,
    getByIdSchema,
    deleteUserSchema,
  };
  public override service;
  public override controller;
  public override router;
  public override entities = {
    UserEntity,
  };

  constructor(private readonly container: Container) {
    super();

    const userRepository = this.container.dataSource.getRepository(this.entities.UserEntity);

    this.service = new UserService(this.container, userRepository);
    this.controller = new UserController(this.service);
    this.router = createRouter(this.controller, this.schemas);
  }
}
