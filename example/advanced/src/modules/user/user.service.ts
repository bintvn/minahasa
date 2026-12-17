import { DuplicateContentError, NotFoundError } from '../../errors.js';
import type { PartialUserbodySchema, UserBaseSchema, UserBodySchema } from './user.schema.js';
import { BaseService } from '../../core/base.service.js';
import type { Container } from '../../core/container.js';
import type { Repository } from 'typeorm';
import type { UserEntity } from './entities/user.entity.js';

export class UserService extends BaseService {
  public readonly name = 'user';

  constructor(
    protected override readonly container: Container,
    protected readonly userRepository: Repository<UserEntity>,
  ) {
    super(container);
  }

  public getAll() {
    return this.userRepository.find();
  }

  public async getById(id: UserBaseSchema['id']) {
    return await this.userRepository.findOneBy({ id });
  }

  public async getByEmail(email: UserBaseSchema['email']) {
    const user = await this.userRepository.findOneBy({ email });

    return user;
  }

  public async create(data: UserBodySchema) {
    const userExists = await this.getByEmail(data.email);

    if (userExists)
      throw new DuplicateContentError(`User with email ${data.email} is already exists.`);

    const user = this.userRepository.save(this.userRepository.create(data));

    return user;
  }

  public async update(id: UserBaseSchema['id'], data: PartialUserbodySchema) {
    const user = await this.getById(id);

    if (!user) throw new NotFoundError(`User with ID ${id} is not found`);

    const userRecord = {
      ...user,
      ...data,
    };

    return await this.userRepository.update(id, userRecord);
  }

  public async delete(id: UserBaseSchema['id']) {
    const user = await this.getById(id);

    if (!user) throw new NotFoundError(`User with ID ${id} is not found`);

    return await this.userRepository.delete(id);
  }
}
