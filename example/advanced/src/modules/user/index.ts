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

  constructor(private readonly container: Container) {
    super();

    this.service = new UserService(this.container);
    this.controller = new UserController(this.service);
    this.router = createRouter(this.controller, this.schemas);
  }
}
