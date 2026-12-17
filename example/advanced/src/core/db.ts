import { DataSource } from 'typeorm';
import type BaseModule from './base.module.js';

const dataSource = new DataSource({
  type: 'mysql',
  host: process.env['DB_HOST'],
  port: process.env['DB_PORT'] ? parseInt(process.env['DB_PORT'], 10) : undefined,
  username: process.env['DB_USERNAME'],
  password: process.env['DB_PASSWORD'],
  database: process.env['DB_NAME'],
  entities: [],
  logging: false,
  synchronize: false,
  timezone: 'Z',
});

export type RegisterModuleEntitiesOptions = {
  dataSource: DataSource;
  modules: Record<string, BaseModule>;
};

export const registerModuleEntities = ({ dataSource, modules }: RegisterModuleEntitiesOptions) => {
  if (dataSource.isInitialized)
    throw new Error('Entities must be registered before DataSource initialization');

  const entities = Object.values(modules).flatMap((module) => Object.values(module.entities ?? {}));

  if (new Set(entities).size !== entities.length)
    throw new Error('An entity is registered by more than one module');

  dataSource.setOptions({ entities });
};

export default dataSource;
