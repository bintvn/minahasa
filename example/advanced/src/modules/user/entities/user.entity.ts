import { Column, Entity } from 'typeorm';
import type { UserBaseSchema } from '../user.schema.js';
import BaseEntity from '../../../core/base.entity.js';

@Entity('user')
export class UserEntity extends BaseEntity {
  @Column({
    name: 'name',
    type: 'varchar',
    length: '255',
  })
  name: string;

  @Column({
    name: 'email',
    type: 'varchar',
    length: '255',
  })
  email: string;

  toJson(): UserBaseSchema {
    return {
      id: this.id,
      name: this.name,
      email: this.email,
    };
  }
}
