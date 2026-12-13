import { randomUUID } from 'node:crypto';
import { DuplicateContentError, NotFoundError } from '../../errors.js';
import type { UserBaseSchema, UserBodySchema } from './user.schema.js';
import { BaseService } from '../../core/base.service.js';
import type { Container } from '../../core/container.js';

export class UserService extends BaseService {
  public readonly name = 'user';
  private readonly users = new Map<string, UserBaseSchema>();

  constructor(protected override readonly container: Container) {
    super(container);
  }

  public getAll(): UserBaseSchema[] {
    return [...this.users.values()];
  }

  public getById(id: UserBaseSchema['id']): UserBaseSchema {
    const user = this.users.get(id);

    if (!user) {
      throw new NotFoundError(`User with ID ${id} is not found`);
    }

    return user;
  }

  public getByEmail(email: UserBaseSchema['email']): UserBaseSchema | undefined {
    const user = [...this.users.values()].find(
      (u) => u.email.toLowerCase() === email.toLowerCase(),
    );

    return user;
  }

  public create(data: UserBodySchema): UserBaseSchema {
    const userExists = this.getByEmail(data.email);

    if (userExists)
      throw new DuplicateContentError(`User with email ${data.email} is already exists.`);

    const user: UserBaseSchema = { id: randomUUID(), ...data };

    this.users.set(user.id, user);

    return user;
  }

  public update(id: UserBaseSchema['id'], data: UserBodySchema): UserBaseSchema {
    this.getById(id);

    const user: UserBaseSchema = { id, ...data };
    this.users.set(id, user);

    return user;
  }

  public delete(id: UserBaseSchema['id']): UserBaseSchema {
    const user = this.getById(id);

    this.users.delete(id);

    return user;
  }
}
